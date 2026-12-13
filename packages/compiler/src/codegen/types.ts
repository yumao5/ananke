// Generates types.ts: a zod schema and the matching TypeScript type for every entity, event, input
// and output. The same shapes are used in the API, in handlers and in database rows.
import type { EndpointDecl, EntityDecl, Field, SourceFile, TypeNode } from "../ast.ts";
import { typeName } from "./naming.ts";
import { GENERATED_HEADER, sourceComment } from "./source.ts";

const PRELUDE = `import { z } from "zod";

/** An amount in the currency's smallest unit: 12.50 EUR is { minor_units: 1250, currency: "EUR" }. */
export const Money = z.object({
  minor_units: z.int(),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
export type Money = z.infer<typeof Money>;

/** A JSON object or array. */
export const Json = z.union([z.record(z.string(), z.json()), z.array(z.json())]);
export type Json = z.infer<typeof Json>;

// Built in
export const Tenant = z.object({
  id: z.uuid(),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
});
export type Tenant = z.infer<typeof Tenant>;
`;

const PRIMITIVES: ReadonlyMap<string, string> = new Map([
  ["String", "z.string()"],
  ["Text", "z.string()"],
  ["Int", "z.int32()"],
  // A decimal is a string, because a number would lose digits.
  ["Decimal", "z.string().regex(/^-?\\d+(\\.\\d+)?$/)"],
  ["Bool", "z.boolean()"],
  ["Timestamp", "z.iso.datetime({ offset: true })"],
  ["Date", "z.iso.date()"],
  ["Email", "z.email()"],
  ["Money", "Money"],
  ["Json", "Json"],
]);

export function generateTypes(files: readonly SourceFile[], roles: readonly string[]): string {
  const blocks = [
    `${GENERATED_HEADER}\n${PRELUDE}`,
    declareSchema("User", [
      "id: z.uuid(),",
      "tenant_id: z.uuid(),",
      `role: ${enumOf(roles)},`,
      "created_at: z.iso.datetime(),",
      "updated_at: z.iso.datetime(),",
    ]),
  ];
  // Entities come first, because outputs refer to their schemas.
  for (const kind of ["entity", "event", "endpoint"] as const) {
    for (const { file, declarations } of files) {
      for (const declaration of declarations) {
        if (declaration.kind !== kind) continue;
        const comment = sourceComment(file, declaration.pos);
        switch (declaration.kind) {
          case "entity":
            blocks.push(`${comment}\n${entitySchema(declaration)}`);
            break;
          case "event":
            blocks.push(
              `${comment}\n${declareSchema(typeName(declaration.name.text), fieldLines(declaration.fields))}`,
            );
            break;
          case "endpoint":
            blocks.push(`${comment}\n${endpointSchemas(declaration)}`);
            break;
        }
      }
    }
  }
  return blocks.join("\n");
}

function entitySchema({ name, scope, fields }: EntityDecl): string {
  return declareSchema(typeName(name.text), [
    "id: z.uuid(),",
    ...(scope === "tenant_scoped" ? ["tenant_id: z.uuid(),"] : []),
    ...fieldLines(fields),
    "created_at: z.iso.datetime(),",
    "updated_at: z.iso.datetime(),",
  ]);
}

function endpointSchemas({ name, input, output }: EndpointDecl): string {
  const prefix = typeName(name.text);
  const outputName = `${prefix}Output`;
  const declared = `export const ${outputName} = ${schemaOf(output)};\nexport type ${outputName} = z.infer<typeof ${outputName}>;\n`;
  // In an input, leaving out an Option field means null.
  const lines = (input ?? []).map(({ name: field, type }) => {
    const optional = type.kind === "ref" && type.name === "Option";
    return `${field.text}: ${schemaOf(type)}${optional ? ".default(null)" : ""},`;
  });
  return `${declareSchema(`${prefix}Input`, lines)}${declared}`;
}

function declareSchema(name: string, lines: readonly string[]): string {
  const body = lines.length === 0 ? "{}" : `{\n${lines.map((line) => `  ${line}\n`).join("")}}`;
  return `export const ${name} = z.object(${body});\nexport type ${name} = z.infer<typeof ${name}>;\n`;
}

function fieldLines(fields: readonly Field[]): string[] {
  return fields.map(({ name, type }) => `${name.text}: ${schemaOf(type)},`);
}

function schemaOf(type: TypeNode): string {
  if (type.kind === "union") return enumOf(type.tags.map(({ text }) => text));
  const primitive = PRIMITIVES.get(type.name);
  if (primitive !== undefined) return primitive;
  if (type.name === "Id") return "z.uuid()";
  if (type.arg === null) return typeName(type.name);
  const inner = schemaOf(type.arg);
  return type.name === "List" ? `z.array(${inner})` : `${inner}.nullable()`;
}

function enumOf(tags: readonly string[]): string {
  return `z.enum([${tags.map((tag) => `"${tag}"`).join(", ")}])`;
}
