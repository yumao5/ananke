// Built-in names, and spelling suggestions for names that do not exist.

/** Type names that take no argument. */
export const PRIMITIVES: readonly string[] = [
  "String",
  "Text",
  "Int",
  "Decimal",
  "Bool",
  "Timestamp",
  "Date",
  "Email",
  "Money",
  "Json",
];
/** Type names written with one argument, as in `List<T>`. */
export const GENERICS: readonly string[] = ["Option", "List", "Id"];
/** Entities provided by the runtime. */
export const BUILT_IN_ENTITIES: readonly string[] = ["Tenant", "User"];
export const SIDE_EFFECTS: readonly string[] = ["db", "email", "http", "clock"];
export const AUTOMATIC_FIELDS: readonly string[] = ["id", "tenant_id", "created_at", "updated_at"];

/**
 * The candidate closest to `name`, or null when none is close. At most 2 edits, and fewer for short
 * names: `smtp` is 2 edits from `http` but is not a misspelling of it.
 */
export function closest(name: string, candidates: Iterable<string>): string | null {
  const limit = Math.min(2, Math.max(1, Math.floor(name.length / 3)));
  let best: string | null = null;
  let bestDistance = limit + 1;
  for (const candidate of candidates) {
    const sameLetters = candidate.toLowerCase() === name.toLowerCase();
    const distance = sameLetters ? 0 : editDistance(name, candidate);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

/** Insertions, deletions, substitutions and swaps of neighbouring letters. */
export function editDistance(a: string, b: string): number {
  let beforePrevious: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      let cost = Math.min(
        at(previous, j) + 1,
        at(current, j - 1) + 1,
        at(previous, j - 1) + (same ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        cost = Math.min(cost, at(beforePrevious, j - 2) + 1);
      }
      current.push(cost);
    }
    beforePrevious = previous;
    previous = current;
  }
  return at(previous, b.length);
}

function at(row: number[], index: number): number {
  return row[index] ?? Number.POSITIVE_INFINITY;
}

/** "Replace `x` with `y`" when something close exists, otherwise `fallback`. */
export function replaceFix(name: string, candidates: Iterable<string>, fallback: string): string {
  const suggestion = closest(name, candidates);
  return suggestion === null ? fallback : `Replace \`${name}\` with \`${suggestion}\``;
}

/** At most this many of a project's own names are listed in a fix. */
export const MAX_LISTED = 8;

/** "`a`, `b` or `c`" */
export function listNames(names: readonly string[]): string {
  const quoted = names.map((name) => `\`${name}\``);
  const last = quoted.at(-1) ?? "";
  return quoted.length < 2 ? last : `${quoted.slice(0, -1).join(", ")} or ${last}`;
}
