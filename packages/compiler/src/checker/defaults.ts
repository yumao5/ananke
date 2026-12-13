// L014: the value in `@default(...)` must fit the field's type.
import type { EntityField, Literal, TypeNode } from "../ast.ts";
import { closest } from "./names.ts";
import type { Report } from "./symbols.ts";
import { typeText } from "./types.ts";

/** For each type that can have a default: what it accepts, and an example. */
const ACCEPTED: ReadonlyMap<string, { accepts: (value: Literal) => boolean; example: string }> =
  new Map([
    ["String", { accepts: isString, example: '"text"' }],
    ["Text", { accepts: isString, example: '"text"' }],
    ["Int", { accepts: isInt32, example: "0" }],
    [
      "Decimal",
      { accepts: ({ kind }: Literal) => kind === "integer" || kind === "decimal", example: "0.5" },
    ],
    ["Bool", { accepts: ({ kind }: Literal) => kind === "boolean", example: "false" }],
    ["Email", { accepts: matches(/^[^\s@]+@[^\s@]+\.[^\s@]+$/), example: '"team@example.com"' }],
    ["Date", { accepts: isDate, example: '"2026-01-31"' }],
    ["Timestamp", { accepts: isTimestamp, example: '"2026-01-31T09:00:00Z"' }],
  ]);

export function checkDefault(field: EntityField, value: Literal, report: Report): void {
  const type = unwrapOption(field.type);
  const fail = (message: string, fix: string): void => report("L014", value.pos, message, fix);
  const shown = literalText(value);

  if (type.kind === "union") {
    const tags = type.tags.map(({ text }) => text);
    if (value.kind === "tag" && tags.includes(value.name)) return;
    const written = value.kind === "tag" ? value.name : value.kind === "string" ? value.value : "";
    fail(
      `${shown} is not a tag of \`${typeText(type)}\``,
      `Write \`@default(${closest(written, tags) ?? tags[0] ?? ""})\``,
    );
    return;
  }

  const rule = ACCEPTED.get(type.name);
  if (rule === undefined) {
    fail(
      `A \`${typeText(type)}\` field cannot have a default`,
      "Remove `@default(...)` and set the value in the handler",
    );
  } else if (!rule.accepts(value)) {
    fail(
      `${shown} is not a valid default for \`${typeText(type)}\``,
      `Write a \`${type.name}\` value such as \`@default(${rule.example})\`, or remove \`@default\``,
    );
  }
}

function unwrapOption(type: TypeNode): TypeNode {
  return type.kind === "ref" && type.name === "Option" && type.arg !== null
    ? unwrapOption(type.arg)
    : type;
}

function literalText(value: Literal): string {
  switch (value.kind) {
    case "integer":
    case "decimal":
      return `\`${value.text}\``;
    case "string":
      return `\`${JSON.stringify(value.value)}\``;
    case "boolean":
      return `\`${value.value}\``;
    case "tag":
      return `\`${value.name}\``;
  }
}

/** `Int` is a 32-bit integer in the database. */
function isInt32(value: Literal): boolean {
  return value.kind === "integer" && Number(value.text) === (Number(value.text) | 0);
}

function isString(value: Literal): boolean {
  return value.kind === "string";
}

function matches(pattern: RegExp): (value: Literal) => boolean {
  return (value) => value.kind === "string" && pattern.test(value.value);
}

function isDate(value: Literal): boolean {
  return value.kind === "string" && isCalendarDate(value.value);
}

function isTimestamp(value: Literal): boolean {
  if (value.kind !== "string") return false;
  const match = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.exec(
    value.value,
  );
  return match !== null && isCalendarDate(match[1] ?? "") && !Number.isNaN(Date.parse(value.value));
}

/** Rejects days that do not exist, which `Date` would roll over: 2026-02-30. */
function isCalendarDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}
