// Valid and invalid example values, as TypeScript source, for the generated tests.
import type { EntityDecl, TypeNode } from "../ast.ts";

/**
 * A valid value, or null when there is none because it needs a row that does not exist.
 * `n` is an expression that makes values of different rows distinct, or "" when not needed.
 */
export function sampleOf(
  type: TypeNode,
  name: string,
  n: string,
  idOf: (entity: string) => string | null,
): string | null {
  if (type.kind === "union") return JSON.stringify(type.tags[0]?.text);
  const text = (before: string, after = "") =>
    n === "" ? `"${before}${after}"` : `\`${before}\${${n}}${after}\``;
  switch (type.name) {
    case "String":
    case "Text":
      return text(name);
    case "Email":
      return text("user", "@example.com");
    case "Int":
      return n === "" ? "1" : n;
    case "Decimal":
      return n === "" ? '"1.50"' : `\`\${${n}}.50\``;
    case "Bool":
      return "true";
    case "Timestamp":
      return '"2026-01-31T12:00:00.000Z"';
    case "Date":
      return '"2026-01-31"';
    case "Money":
      return `{ minor_units: ${n === "" ? "100" : n}, currency: "EUR" }`;
    case "Json":
      return '{ key: "value" }';
  }
  const [inner] = type.arg === null ? [] : [type.arg];
  if (inner === undefined) return null;
  if (type.name === "Id") return inner.kind === "ref" ? idOf(inner.name) : null;
  const value = sampleOf(inner, name, n, idOf);
  return type.name === "List" && value !== null ? `[${value}]` : value;
}

/** A value of the wrong type, or null when every text is valid and the value comes from the URL. */
export function invalidSampleOf(type: TypeNode, inUrl: boolean): string | null {
  if (type.kind === "union") return '"not a tag"';
  if (type.name === "Option" && type.arg !== null) return invalidSampleOf(type.arg, inUrl);
  if (type.name === "String" || type.name === "Text") return inUrl ? null : "123";
  return '"not valid"';
}

/** A value that no output of this type can have. It contains the word "leaked". */
export function invalidOutputOf(type: TypeNode): string {
  if (type.kind === "ref") {
    if (type.name === "Option" && type.arg !== null) return invalidOutputOf(type.arg);
    if (type.name === "String" || type.name === "Text") return '{ "leaked": true }';
  }
  return '"leaked"';
}

/** The entity that a value refers to with `Id<E>`, also inside Option and List. */
export function referenceIn(type: TypeNode): string | null {
  if (type.kind === "union" || type.arg === null) return null;
  if (type.name === "Id") return type.arg.kind === "ref" ? type.arg.name : null;
  return referenceIn(type.arg);
}

/**
 * Orders entities so that each comes after the ones it must refer to. Leaves out entities that
 * can never have a first row, because they require each other.
 */
export function creationOrder<T extends { decl: EntityDecl }>(entities: readonly T[]): T[] {
  const ordered: T[] = [];
  const available = new Set(["Tenant", "User"]);
  for (;;) {
    const next = entities.find(
      ({ decl }) =>
        !available.has(decl.name.text) &&
        decl.fields.every(({ type }) => {
          const target = referenceIn(type);
          const optional = type.kind === "ref" && type.name === "Option";
          return target === null || optional || available.has(target);
        }),
    );
    if (next === undefined) return ordered;
    available.add(next.decl.name.text);
    ordered.push(next);
  }
}
