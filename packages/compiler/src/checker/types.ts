// Checks on type expressions: L002, and L003 for repeated union tags.
import type { Name, TypeNode } from "../ast.ts";
import {
  BUILT_IN_ENTITIES,
  closest,
  GENERICS,
  listNames,
  MAX_LISTED,
  PRIMITIVES,
} from "./names.ts";
import { checkUnique, type Report, type Symbols, scopeOf } from "./symbols.ts";

/** Names that agents bring from other languages. */
const FOREIGN_TYPES: ReadonlyMap<string, string> = new Map([
  ["boolean", "Bool"],
  ["integer", "Int"],
  ["number", "Decimal"],
  ["float", "Decimal"],
  ["double", "Decimal"],
  ["datetime", "Timestamp"],
  ["array", "List"],
]);

/** Where a type is written. Only `output` takes whole entities, and only `column` is stored. */
export type Place = "column" | "payload" | "output";

/**
 * Checks a type and returns whether it is valid. A bare entity name is a type only where whole
 * entities are allowed, which is in `output`.
 */
export function checkType(type: TypeNode, symbols: Symbols, report: Report, place: Place): boolean {
  if (type.kind === "union") {
    checkUnique(type.tags, "union tag", report);
    const builtIn = type.tags.find(({ text }) => [...PRIMITIVES, ...GENERICS].includes(text));
    if (builtIn === undefined) return true;
    report(
      "L002",
      builtIn.pos,
      `\`${builtIn.text}\` is a type, but a union is made of tags`,
      "Use tags such as `Draft | Sent`, or choose one type",
    );
    return false;
  }

  const { name, arg, pos } = type;
  const fail = (message: string, fix: string): false => {
    report("L002", pos, message, fix);
    return false;
  };
  const entityNames = [...symbols.entities.keys(), ...BUILT_IN_ENTITIES];

  if (PRIMITIVES.includes(name)) {
    return arg === null || fail(`\`${name}\` takes no type argument`, `Write \`${name}\``);
  }
  if (name === "Id") {
    if (arg === null)
      return fail("`Id` needs an entity", "Write `Id<Entity>`, for example `Id<User>`");
    if (arg.kind === "ref" && arg.arg === null && entityNames.includes(arg.name)) return true;
    const target = typeText(arg);
    const suggestion = closest(target, entityNames);
    report(
      "L002",
      arg.pos,
      `\`Id<${target}>\` refers to an entity that does not exist`,
      suggestion === null
        ? `Use a declared entity, such as ${listNames(entityNames.slice(0, MAX_LISTED))}`
        : `Replace \`Id<${target}>\` with \`Id<${suggestion}>\``,
    );
    return false;
  }
  if (GENERICS.includes(name)) {
    if (arg === null) return fail(`\`${name}\` needs a type argument`, `Write \`${name}<String>\``);
    if (arg.kind === "ref" && name === "Option" && arg.name === "Option") {
      return fail("`Option` inside `Option` has no meaning", `Write \`${typeText(arg)}\``);
    }
    if (!checkType(arg, symbols, report, place)) return false;
    const item = name === "List" && place === "column" ? findId(arg) : null;
    if (item === null) return true;
    return fail(
      `An entity cannot store a list of ids: the database could not check that each \`${item}\` exists and belongs to the same tenant`,
      `Remove the field and declare an entity that links the two, with one \`Id<...>\` field for each side`,
    );
  }
  if (entityNames.includes(name) && arg === null) {
    if (place === "output") return true;
    return fail(
      `The entity \`${name}\` cannot be embedded here`,
      `Reference it by id: \`Id<${name}>\``,
    );
  }

  const suggestion =
    FOREIGN_TYPES.get(name.toLowerCase()) ??
    closest(name, arg === null ? [...PRIMITIVES, ...entityNames] : GENERICS);
  if (suggestion === null) {
    return fail(
      `Unknown type \`${name}\``,
      `Use a built-in type (${listNames(PRIMITIVES)}), \`Option<T>\`, \`List<T>\`, \`Id<Entity>\` or a union of at least two tags`,
    );
  }
  const embedded = entityNames.includes(suggestion) && place !== "output";
  return fail(
    `Unknown type \`${name}\``,
    `Replace \`${name}\` with \`${embedded ? `Id<${suggestion}>` : suggestion}\``,
  );
}

/** The entity of an `Id<E>` anywhere inside the type. */
function findId(type: TypeNode): string | null {
  if (type.kind === "union" || type.arg === null) return null;
  if (type.name === "Id") return typeText(type.arg);
  return findId(type.arg);
}

/** The tenant_scoped entities a type mentions, directly or through `Id<E>`. */
export function tenantReferences(type: TypeNode, symbols: Symbols): Name[] {
  if (type.kind === "union") return [];
  if (type.arg !== null) return tenantReferences(type.arg, symbols);
  return scopeOf(type.name, symbols) === "tenant_scoped"
    ? [{ text: type.name, pos: type.pos }]
    : [];
}

/** The type as written in source. */
export function typeText(type: TypeNode): string {
  if (type.kind === "union") return type.tags.map(({ text }) => text).join(" | ");
  return type.arg === null ? type.name : `${type.name}<${typeText(type.arg)}>`;
}
