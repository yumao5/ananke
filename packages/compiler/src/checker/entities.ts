// Checks on entities and events: L010, L011, L012 and L015; defaults are in defaults.ts.
import type { Attribute, EntityDecl, EntityField, EventDecl } from "../ast.ts";
import { columnName } from "../codegen/naming.ts";
import { checkDefault } from "./defaults.ts";
import { AUTOMATIC_FIELDS } from "./names.ts";
import { checkUnique, type Report, type Symbols } from "./symbols.ts";
import { checkType, tenantReferences, typeText } from "./types.ts";

export function checkEvent(event: EventDecl, symbols: Symbols, report: Report): void {
  checkUnique(
    event.fields.map(({ name }) => name),
    "field",
    report,
  );
  for (const { type } of event.fields) checkType(type, symbols, report, "payload");
}

export function checkEntity(entity: EntityDecl, symbols: Symbols, report: Report): void {
  const { name, scope, fields } = entity;
  if (scope === null) {
    report(
      "L010",
      name.pos,
      `Entity \`${name.text}\` does not say whether its rows belong to a tenant`,
      `Write \`entity ${name.text} tenant_scoped {\`, or \`global\` if every tenant shares the data`,
    );
  }
  checkUnique(
    fields.map((field) => field.name),
    "field",
    report,
  );
  const columns = new Map(AUTOMATIC_FIELDS.map((field) => [field, field]));
  for (const field of fields) {
    if (AUTOMATIC_FIELDS.includes(field.name.text)) {
      report(
        "L011",
        field.name.pos,
        `Ananke adds the field \`${field.name.text}\` automatically`,
        `Remove the field \`${field.name.text}\``,
      );
      continue;
    }
    if (!checkType(field.type, symbols, report, "column")) continue;
    if (
      scope !== "global" &&
      typeText(field.type).replace(/^Option<(.*)>$/, "$1") === "Id<Tenant>"
    ) {
      report(
        "L011",
        field.name.pos,
        `Ananke already links every row of \`${name.text}\` to its tenant, with the field \`tenant_id\``,
        `Remove the field \`${field.name.text}\``,
      );
      continue;
    }
    const column = columnName(field);
    const other = columns.get(column);
    if (other !== undefined && other !== field.name.text) {
      report(
        "L003",
        field.name.pos,
        `The fields \`${other}\` and \`${field.name.text}\` would both be the column \`${column}\``,
        `Rename \`${field.name.text}\``,
      );
    }
    columns.set(column, field.name.text);
    if (scope === "global") {
      for (const reference of tenantReferences(field.type, symbols)) {
        report(
          "L012",
          reference.pos,
          `Global entity \`${name.text}\` cannot reference \`${reference.text}\`, which belongs to a tenant`,
          `Write \`entity ${name.text} tenant_scoped {\`, or remove the field \`${field.name.text}\``,
        );
      }
    }
    checkAttributes(field, report);
    for (const attribute of field.attributes) {
      if (attribute.kind === "default") checkDefault(field, attribute.value, report);
    }
  }
}

/** L015. Reports only the first problem of a field, because the fixes overlap. */
function checkAttributes(field: EntityField, report: Report): void {
  const { name, type, attributes } = field;
  const find = (kind: Attribute["kind"]) => attributes.find((attribute) => attribute.kind === kind);
  const fail = (attribute: Attribute, message: string, fix: string): void =>
    report("L015", attribute.pos, message, fix);

  const repeated = attributes.find((attribute) => find(attribute.kind) !== attribute);
  const unique = find("unique");
  const index = find("index");
  const indexed = unique ?? index;
  const kind = type.kind === "ref" ? type.name : "union";
  const inner = type.kind === "ref" && kind === "Option" ? type.arg : type;
  const innerName = inner?.kind === "ref" ? inner.name : "";

  if (repeated !== undefined) {
    fail(
      repeated,
      `\`@${repeated.kind}\` appears more than once on \`${name.text}\``,
      `Keep one \`@${repeated.kind}\``,
    );
  } else if (indexed !== undefined && (innerName === "List" || innerName === "Json")) {
    fail(
      indexed,
      `\`@${indexed.kind}\` is not supported on \`${typeText(type)}\``,
      `Remove \`@${indexed.kind}\``,
    );
  } else if (unique !== undefined && kind === "Option" && inner !== null) {
    fail(
      unique,
      "`@unique` is not supported on `Option<T>`: any number of rows could leave the field empty",
      `Write \`${name.text}: ${typeText(inner)} @unique\`, or remove \`@unique\``,
    );
  } else if (unique !== undefined && find("default") !== undefined) {
    fail(
      unique,
      "`@unique` and `@default` conflict: a second row with the default would not be unique",
      "Remove `@default` or `@unique`",
    );
  } else if (unique !== undefined && index !== undefined) {
    fail(index, "`@unique` already creates an index", "Remove `@index`");
  }
}
