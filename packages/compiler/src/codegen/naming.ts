// Names in the generated code and in the database. The checker uses them too, to report names that
// are different in Ananke but would become the same in the output.
import { createHash } from "node:crypto";
import type { Field } from "../ast.ts";

/** PostgreSQL cuts longer identifiers short, which could make two of them equal. */
const MAX_SQL_NAME = 63;

/** `InvoiceItem` and `invoice_item` become `InvoiceItem`. */
export function typeName(name: string): string {
  return name
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");
}

/** `InvoiceItem` becomes `invoice_items`. */
export function tableName(entity: string): string {
  const words = entity
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1_$2")
    .toLowerCase();
  if (/[^aeiou]y$/.test(words)) return sqlName(`${words.slice(0, -1)}ies`);
  return sqlName(`${words}${/(s|x|z|ch|sh)$/.test(words) ? "es" : "s"}`);
}

const tableConsts = new Map<string, string>();

/**
 * The exported constant of a table: `InvoiceItem` becomes `invoiceItems`. Remembered, because the
 * tests of each endpoint need the names of all tables.
 */
export function tableConst(entity: string): string {
  const known = tableConsts.get(entity);
  if (known !== undefined) return known;
  const name = tableName(entity).replace(/_+([a-z0-9])/g, (_, letter: string) =>
    letter.toUpperCase(),
  );
  tableConsts.set(entity, name);
  return name;
}

/** References get an `_id` suffix: `customer: Id<Customer>` is the column `customer_id`. */
export function columnName({ name, type }: Field): string {
  const inner = type.kind === "ref" && type.name === "Option" ? type.arg : type;
  const isReference = inner?.kind === "ref" && inner.name === "Id";
  return sqlName(isReference && !name.text.endsWith("_id") ? `${name.text}_id` : name.text);
}

/** Joins the parts with `_`; a name that is too long is cut and made unique with a hash. */
export function sqlName(...parts: string[]): string {
  const name = parts.join("_");
  if (name.length <= MAX_SQL_NAME) return name;
  const hash = createHash("sha256").update(name).digest("hex").slice(0, 8);
  return `${name.slice(0, MAX_SQL_NAME - 9)}_${hash}`;
}
