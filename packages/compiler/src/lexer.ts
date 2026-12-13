// Lexer for .ananke files, following section 2 of docs/spec.md.
//
// The lexer never stops at an error. It reports the problem and, where the intent is clear, still
// emits the token the author meant, so the parser does not report the same mistake again.
import type { Position } from "./diagnostics.ts";

export const KEYWORDS: ReadonlySet<string> = new Set(
  (
    "roles entity event policy endpoint listener tenant_scoped global public " +
    "input output errors uses emits on user in and or not true false"
  ).split(" "),
);

export type TokenKind =
  | "ident"
  | "keyword"
  | "punct"
  | "integer"
  | "decimal"
  | "string"
  | "path"
  | "eof";

export type Token = {
  kind: TokenKind;
  /** Source text, except for strings, where it is the decoded value. */
  text: string;
  pos: Position;
  /** UTF-16 offsets into the source. */
  start: number;
  end: number;
};

export type SyntaxProblem = { pos: Position; offset: number; message: string; fix: string };

export type LexResult = { tokens: Token[]; problems: SyntaxProblem[] };

const IDENT = /[A-Za-z][A-Za-z0-9_]*/y;
// Takes in trailing letters, digits and dots so that `12abc` or `1.2.3` is one bad number.
const NUMBER = /-?[0-9][A-Za-z0-9_.]*/y;
const INTEGER = /^-?(0|[1-9][0-9]*)$/;
const DECIMAL = /^-?[0-9]+\.[0-9]+$/;
const PATH = /\/[^\s]*/y;
const LITERAL_SEGMENT = /^[a-z0-9_-]+$/;
const PARAM_SEGMENT = /^:[a-z][a-z0-9_]*$/;
const PUNCTUATION = "{}()[]<>:,|=@.";
const ESCAPES: ReadonlyMap<string, string> = new Map([
  ['"', '"'],
  ["\\", "\\"],
  ["n", "\n"],
  ["t", "\t"],
]);

export function lex(source: string): LexResult {
  const tokens: Token[] = [];
  const problems: SyntaxProblem[] = [];
  let offset = 0;
  let line = 1;
  let col = 1;

  const here = (): Position => ({ line, col });

  const advanceTo = (end: number): void => {
    while (offset < end) {
      const code = source.codePointAt(offset) ?? 0;
      offset += code > 0xffff ? 2 : 1;
      if (code === 10) {
        line += 1;
        col = 1;
      } else {
        col += 1;
      }
    }
  };

  const problem = (message: string, fix: string, pos = here(), at = offset): void => {
    problems.push({ pos, offset: at, message, fix });
  };

  const push = (kind: TokenKind, text: string, end: number): void => {
    tokens.push({ kind, text, pos: here(), start: offset, end });
    advanceTo(end);
  };

  const matchAt = (pattern: RegExp): string | null => {
    pattern.lastIndex = offset;
    return pattern.exec(source)?.[0] ?? null;
  };

  const endOfLine = (): number => {
    const newline = source.indexOf("\n", offset);
    return newline === -1 ? source.length : newline;
  };

  const lexString = (quote: string): void => {
    const start = offset;
    const pos = here();
    if (quote === "'") {
      problem(
        "Expected a double-quoted string, found a single quote",
        'Write the string as `"..."`',
      );
    }
    advanceTo(offset + 1);
    let value = "";
    for (;;) {
      const char = source[offset];
      if (char === undefined || char === "\n" || source.startsWith("\r\n", offset)) {
        problem(
          'Expected `"` to close the string before the end of the line',
          `Close the string on the same line: \`${JSON.stringify(value)}\``,
          pos,
          start,
        );
        break;
      }
      if (char === quote) {
        advanceTo(offset + 1);
        break;
      }
      if (char === "\\") {
        const next = source[offset + 1];
        const decoded = next === undefined ? undefined : ESCAPES.get(next);
        if (decoded !== undefined) {
          value += decoded;
          advanceTo(offset + 2);
          continue;
        }
        if (next !== quote) {
          problem(
            'Expected one of the escapes `\\"`, `\\\\`, `\\n` or `\\t` after a backslash',
            "Write `\\\\` for a literal backslash",
          );
        }
        // Step over the escaped quote of a single-quoted string, or just the backslash.
        advanceTo(offset + 1);
        if (next === quote) {
          value += quote;
          advanceTo(offset + 1);
        }
        continue;
      }
      const from = offset;
      advanceTo(offset + 1);
      value += source.slice(from, offset);
    }
    tokens.push({ kind: "string", text: value, pos, start, end: offset });
  };

  const lexNumber = (text: string): void => {
    const end = offset + text.length;
    const isDecimal = DECIMAL.test(text);
    if (!isDecimal && !INTEGER.test(text)) {
      problem(
        `Expected an integer such as \`12\` or a decimal such as \`12.50\`, found \`${text}\``,
        `Write \`${suggestNumber(text)}\``,
      );
    }
    push(isDecimal ? "decimal" : "integer", text, end);
  };

  const lexPath = (text: string): void => {
    const complaint = checkPath(text);
    if (complaint !== null) {
      problem(complaint, `Write the path as \`${suggestPath(text)}\``);
    }
    push("path", text, offset + text.length);
  };

  /** Operators from other languages: report them and continue with the Ananke spelling. */
  const lexForeignOperator = (): boolean => {
    if (source.startsWith("&&", offset)) {
      problem("Expected `and`, found `&&`", "Write `and`");
      push("keyword", "and", offset + 2);
      return true;
    }
    if (source.startsWith("||", offset)) {
      problem(
        "Expected `or` or a single `|`, found `||`",
        "Write `or` in a policy, or `|` between union tags and errors",
      );
      // Only a policy has `or`; there the previous token closes a comparison or a group.
      const previous = tokens.at(-1);
      const beforePrevious = tokens.at(-2);
      const inPolicy =
        previous?.text === "]" || previous?.text === ")" || beforePrevious?.text === "==";
      if (inPolicy) push("keyword", "or", offset + 2);
      else push("punct", "|", offset + 2);
      return true;
    }
    if (source.startsWith("!=", offset)) {
      problem(
        "Expected `in` or `==`, found `!=`",
        "Negate the whole comparison: `not user.role == Member`",
      );
      push("punct", "==", offset + 2);
      return true;
    }
    if (source[offset] === "!") {
      problem("Expected `not`, found `!`", "Write `not`");
      push("keyword", "not", offset + 1);
      return true;
    }
    return false;
  };

  const lexUnknown = (): void => {
    const char = String.fromCodePoint(source.codePointAt(offset) ?? 0);
    const previous = tokens.at(-1);
    if (char === "#") {
      problem("Expected `//` to start a comment, found `#`", "Start the comment with `//`");
      advanceTo(endOfLine());
      return;
    }
    if (char === "?") {
      const name = previous?.kind === "ident" ? previous.text : "T";
      const fix = source[offset + 1] === ":" ? `${name}: Option<T>` : `Option<${name}>`;
      problem("Expected `Option<T>` for a nullable type, found `?`", `Write \`${fix}\``);
    } else if (char === ";") {
      problem("Expected no `;`: whitespace ends a declaration", "Remove the `;`");
    } else {
      const shown = /[\p{C}\p{Z}]/u.test(char)
        ? `U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`
        : `\`${char}\``;
      problem(
        `Expected a name, a literal or punctuation, found the character ${shown}`,
        `Remove ${shown}; names use only the letters A-Z and a-z, digits and \`_\``,
      );
    }
    advanceTo(offset + 1);
  };

  if (source.startsWith("﻿")) {
    problem("Expected UTF-8 without a byte-order mark", "Save the file as UTF-8 without a BOM");
    offset = 1;
  }

  while (offset < source.length) {
    const char = source[offset] ?? "";
    if (char === " " || char === "\t" || char === "\n") {
      advanceTo(offset + 1);
    } else if (source.startsWith("\r\n", offset)) {
      advanceTo(offset + 2);
    } else if (source.startsWith("//", offset)) {
      advanceTo(endOfLine());
    } else if (source.startsWith("/*", offset)) {
      problem(
        "Expected a `//` comment, found a block comment",
        "Start each comment line with `//`",
      );
      const close = source.indexOf("*/", offset + 2);
      advanceTo(close === -1 ? source.length : close + 2);
    } else if (char === "/") {
      lexPath(matchAt(PATH) ?? char);
    } else if (char === '"' || char === "'") {
      lexString(char);
    } else {
      const ident = matchAt(IDENT);
      const number = ident === null ? matchAt(NUMBER) : null;
      if (ident !== null) {
        push(KEYWORDS.has(ident) ? "keyword" : "ident", ident, offset + ident.length);
      } else if (number !== null) {
        lexNumber(number);
      } else if (source.startsWith("==", offset)) {
        push("punct", "==", offset + 2);
      } else if (!lexForeignOperator()) {
        if (PUNCTUATION.includes(char)) push("punct", char, offset + 1);
        else lexUnknown();
      }
    }
  }
  push("eof", "", offset);
  return { tokens, problems };
}

function suggestNumber(text: string): string {
  const sign = text.startsWith("-") ? "-" : "";
  const [whole = "", fraction = ""] = text.replace(/[^0-9.]/g, "").split(".");
  const integer = whole.replace(/^0+(?=[0-9])/, "");
  return sign + (fraction === "" ? integer : `${integer}.${fraction}`);
}

/** Returns what is wrong with a path, or null when it is valid. */
function checkPath(path: string): string | null {
  if (path === "/") return null;
  if (path.endsWith("/")) return `Expected a path without a trailing \`/\`, found \`${path}\``;
  for (const segment of path.slice(1).split("/")) {
    if (PARAM_SEGMENT.test(segment)) {
      const name = segment.slice(1);
      if (KEYWORDS.has(name)) {
        // The parameter must also be an `input` field, and a field cannot be named after a keyword.
        return `Expected a path parameter name, found the reserved word \`${name}\``;
      }
    } else if (!LITERAL_SEGMENT.test(segment)) {
      return `Expected each path segment to be lowercase text like \`invoices\` or a parameter like \`:id\`, found \`${segment}\``;
    }
  }
  return null;
}

/** The closest valid path: `/Invoices/{invoiceId}/` becomes `/invoices/:invoice_id`. */
function suggestPath(path: string): string {
  const segments = path
    .replace(/[?#].*$/, "")
    .split("/")
    .map((segment) => {
      const isParam = /^[:{<[$]/.test(segment);
      const name = segment
        .replace(/([a-z0-9])([A-Z])/g, isParam ? "$1_$2" : "$1-$2")
        .toLowerCase()
        .replace(isParam ? /[^a-z0-9_]/g : /[^a-z0-9_-]/g, "");
      if (!isParam) return name;
      const param = name.replace(/^[^a-z]+/, "");
      if (param === "") return "";
      return KEYWORDS.has(param) ? `:${param}_id` : `:${param}`;
    })
    .filter((segment) => segment !== "");
  return `/${segments.join("/")}`;
}
