// Generates schema.ts: the Drizzle schema that drizzle-kit turns into migrations.
//
// Tenant isolation is enforced by the database itself: a tenant_scoped row can only reference a
// tenant_scoped row of the same tenant, because the foreign key includes tenant_id.
import type { EntityDecl, EntityField, Literal, SourceFile, TypeNode } from "../ast.ts";
import { columnName, sqlName, tableConst, tableName, typeName } from "./naming.ts";
import { GENERATED_HEADER, sourceComment } from "./source.ts";

const TIMESTAMP = `/** A timestamp with time zone, read and written as an ISO 8601 string in UTC. */
const timestamp = customType<{ data: string; driverData: string }>({
  dataType: () => "timestamp (3) with time zone",
  toDriver: (value) => new Date(value).toISOString(),
  fromDriver: (value) => new Date(value).toISOString(),
});
`;

const AUTOMATIC = {
  id: 'id: uuid("id").primaryKey().defaultRandom(),',
  tenant: 'tenant_id: uuid("tenant_id").notNull(),',
  times: [
    'created_at: timestamp("created_at").notNull().default(sql`now()`),',
    'updated_at: timestamp("updated_at").notNull().default(sql`now()`).$onUpdate(() => sql`now()`),',
  ],
};

/** Column builders for types stored as one plain column. */
const BUILDERS: ReadonlyMap<string, string> = new Map([
  ["String", "text"],
  ["Text", "text"],
  ["Email", "text"],
  ["Int", "integer"],
  ["Decimal", "numeric"],
  ["Bool", "boolean"],
  ["Date", "date"],
  ["Timestamp", "timestamp"],
  ["Id", "uuid"],
]);

export function generateSchema(files: readonly SourceFile[], roles: readonly string[]): string {
  const entities = files.flatMap(({ file, declarations }) =>
    declarations.flatMap((entity) => (entity.kind === "entity" ? [{ file, entity }] : [])),
  );
  const scopes = new Map(entities.map(({ entity }) => [entity.name.text, entity.scope]));
  scopes.set("User", "tenant_scoped");

  const tables = [
    `// Built in\n${declareTable("Tenant", [AUTOMATIC.id, ...AUTOMATIC.times], [])}`,
    `// Built in\n${declareTable(
      "User",
      [
        AUTOMATIC.id,
        AUTOMATIC.tenant,
        `role: ${enumColumn("role", roles)}.notNull(),`,
        ...AUTOMATIC.times,
      ],
      [...tenantConstraints("User"), enumCheck("User", "role", "role", roles)],
    )}`,
    ...entities.map(
      ({ file, entity }) => `${sourceComment(file, entity.pos)}\n${entityTable(entity, scopes)}`,
    ),
  ].join("\n");

  const used = (name: string) => new RegExp(`(?<![.\\w"])${name}[(<]`).test(tables + TIMESTAMP);
  const imports = [
    "boolean",
    "check",
    "customType",
    "date",
    "foreignKey",
    "index",
    "integer",
    "jsonb",
    "numeric",
    "pgTable",
    "text",
    "unique",
    "uuid",
  ].filter(used);
  const typesImport = tables.includes("<types.")
    ? 'import type * as types from "./types.ts";\n'
    : "";
  return `${GENERATED_HEADER}
import { sql } from "drizzle-orm";
import {
${imports.map((name) => `  ${name},\n`).join("")}  type PgTableExtraConfigValue,
} from "drizzle-orm/pg-core";
${typesImport}
${TIMESTAMP}
${tables}`;
}

function entityTable(entity: EntityDecl, scopes: ReadonlyMap<string, EntityDecl["scope"]>): string {
  const name = entity.name.text;
  const tenantScoped = entity.scope === "tenant_scoped";
  const constraints = tenantScoped ? tenantConstraints(name) : [];
  for (const field of entity.fields) {
    const key = field.name.text;
    const column = columnName(field);
    const type = withoutOption(field.type);

    if (type.kind === "union") {
      const tags = type.tags.map(({ text }) => text);
      constraints.push(enumCheck(name, key, column, tags));
    } else if (type.name === "Id" && type.arg?.kind === "ref") {
      const target = type.arg.name;
      const withTenant = tenantScoped && scopes.get(target) === "tenant_scoped";
      constraints.push(foreignKeyTo(name, target, key, column, withTenant));
    }

    const columns = tenantScoped ? `table.tenant_id, table.${key}` : `table.${key}`;
    for (const { kind } of field.attributes) {
      if (kind === "default") continue;
      constraints.push(`${kind}("${sqlName(tableName(name), column, kind)}").on(${columns}),`);
    }
  }
  return declareTable(
    name,
    [
      AUTOMATIC.id,
      ...(tenantScoped ? [AUTOMATIC.tenant] : []),
      ...entity.fields.map((field) => columnLine(name, field)),
      ...AUTOMATIC.times,
    ],
    constraints,
  );
}

function declareTable(
  entity: string,
  columns: readonly string[],
  constraints: readonly string[],
): string {
  const indent = (lines: readonly string[]) =>
    lines.map((line) => `    ${line.replaceAll("\n", "\n    ")}\n`).join("");
  // Without the return type, tables that reference each other could not be inferred.
  const extra =
    constraints.length === 0
      ? ""
      : `  (table): PgTableExtraConfigValue[] => [\n${indent(constraints)}  ],\n`;
  return `export const ${tableConst(entity)} = pgTable(
  "${tableName(entity)}",
  {
${indent(columns)}  },
${extra});
`;
}

/** Every tenant_scoped table: belongs to a tenant, and can be the target of a composite key. */
function tenantConstraints(entity: string): string[] {
  return [
    foreignKeyTo(entity, "Tenant", "tenant_id", "tenant_id", false),
    `unique("${sqlName(tableName(entity), "tenant_id", "id", "unique")}").on(table.tenant_id, table.id),`,
  ];
}

function foreignKeyTo(
  entity: string,
  target: string,
  key: string,
  column: string,
  withTenant: boolean,
): string {
  const tenant = withTenant ? "table.tenant_id, " : "";
  // Inside its own definition a table is only available as \`table\`.
  const other = entity === target ? "table" : tableConst(target);
  const otherTenant = withTenant ? `${other}.tenant_id, ` : "";
  return `foreignKey({
  name: "${sqlName(tableName(entity), column, "fk")}",
  columns: [${tenant}table.${key}],
  foreignColumns: [${otherTenant}${other}.id],
}).onDelete("restrict"),`;
}

function columnLine(entity: string, field: EntityField): string {
  const key = field.name.text;
  const column = columnName(field);
  const type = withoutOption(field.type);
  const optional = type !== field.type;
  const defaults = field.attributes.flatMap((attribute) =>
    attribute.kind === "default" ? [`.default(${defaultValue(attribute.value, type)})`] : [],
  );
  return `${key}: ${columnBuilder(entity, key, column, type)}${optional ? "" : ".notNull()"}${defaults.join("")},`;
}

function columnBuilder(entity: string, key: string, column: string, type: TypeNode): string {
  if (type.kind === "union") {
    return enumColumn(
      column,
      type.tags.map(({ text }) => text),
    );
  }
  const builder = BUILDERS.get(type.name);
  if (builder !== undefined) return `${builder}("${column}")`;
  // Money, Json and List<T>
  return `jsonb("${column}").$type<NonNullable<types.${typeName(entity)}["${key}"]>>()`;
}

function enumColumn(column: string, tags: readonly string[]): string {
  return `text("${column}", { enum: [${tags.map((tag) => `"${tag}"`).join(", ")}] })`;
}

/** The enum of a text column is only a TypeScript type; this makes the database check it too. */
function enumCheck(entity: string, key: string, column: string, tags: readonly string[]): string {
  const values = tags.map((tag) => `'${tag}'`).join(", ");
  return `check("${sqlName(tableName(entity), column, "check")}", sql\`\${table.${key}} in (${values})\`),`;
}

function defaultValue(value: Literal, type: TypeNode): string {
  switch (value.kind) {
    case "integer":
    case "decimal":
      return type.kind === "ref" && type.name === "Decimal" ? `"${value.text}"` : value.text;
    case "string":
      return JSON.stringify(value.value);
    case "boolean":
      return String(value.value);
    case "tag":
      return `"${value.name}"`;
  }
}

function withoutOption(type: TypeNode): TypeNode {
  return type.kind === "ref" && type.name === "Option" && type.arg !== null ? type.arg : type;
}
