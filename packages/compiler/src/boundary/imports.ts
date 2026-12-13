// L041: what files under src/handlers/ and src/lib/ may import, and which globals they may not use.
//
// Imports are checked against a list of what is allowed, because a list of what is forbidden can
// never be complete: every npm package could open a connection.
import { isBuiltin } from "node:module";
import { posix } from "node:path";
import { SyntaxKind } from "typescript/unstable/ast";
import type { Position } from "../diagnostics.ts";
import { positionAt, type Token, tokenize } from "./tokens.ts";

export type Problem = { pos: Position; message: string; fix: string };

const ALLOWED_PACKAGES = ["@anankejs/runtime", "zod"];
/** Node.js modules that only compute. */
const ALLOWED_BUILTINS = ["assert", "assert/strict", "buffer", "crypto", "path", "url", "util"];
const ALLOWED_GENERATED = ["generated/context.ts", "generated/types.ts"];

const HTTP_FIX = "Add `http` to `uses` in the declaration, and call `ctx.http.fetch(...)`";
const DB_FIX = "Use `ctx.db`; add `db` to `uses` in the declaration if it is missing";
const GENERAL_FIX =
  "Import only `@anankejs/runtime`, `zod`, `generated/context.ts`, `generated/types.ts` and files in `src/handlers/` and `src/lib/`";

const DATABASE = /^(drizzle-orm|drizzle-kit|pg|postgres|@electric-sql\/pglite)(\/|$)/;
const NETWORK = /^(node:)?(net|http|https|http2|tls|dgram|undici|axios)(\/|$)/;

const FORBIDDEN_GLOBALS: ReadonlyMap<string, string> = new Map([
  ["fetch", HTTP_FIX],
  ["WebSocket", HTTP_FIX],
  ["EventSource", HTTP_FIX],
  ["XMLHttpRequest", HTTP_FIX],
  ["process", "Pass configuration in through the services that `createApp` gets, and use `ctx`"],
  ["require", "Use an `import` at the top of the file"],
  ["globalThis", "Use `ctx` for side effects, and other globals by their own name"],
  ["global", "Use `ctx` for side effects, and other globals by their own name"],
  ["eval", "Write the code directly"],
  ["Function", "Write the function directly, or its type as `(input: Input) => Output`"],
]);

/** `file` is relative to the project root, with `/`. */
export function checkImports(file: string, text: string): Problem[] {
  const tokens = tokenize(text);
  return tokens.flatMap((token, i): Problem[] => {
    const previous = tokens[i - 1];
    const next = tokens[i + 1];
    const problem = (message: string, fix: string): Problem[] => [
      { pos: positionAt(text, token.start), message, fix },
    ];
    if (isMember(previous)) return [];

    if (token.kind === SyntaxKind.ImportKeyword && next?.kind === SyntaxKind.OpenParenToken) {
      return problem(
        "`import(...)` is not allowed in a handler",
        "Use an `import` at the top of the file",
      );
    }
    // Both `import "x"` and `import ... from "x"`; only an import or export has `from "x"`.
    const isSpecifier =
      token.kind === SyntaxKind.StringLiteral &&
      (previous?.kind === SyntaxKind.ImportKeyword || previous?.kind === SyntaxKind.FromKeyword);
    if (isSpecifier) {
      const fix = importFix(file, token.value);
      return fix === null ? [] : problem(`A handler may not import \`${token.value}\``, fix);
    }
    const fix = isName(token) ? FORBIDDEN_GLOBALS.get(token.value) : undefined;
    if (fix === undefined || isKey(previous, next)) return [];
    return problem(
      `A handler may not use \`${token.value}\`, also not as the name of a variable`,
      fix,
    );
  });
}

/** How to fix an import, or null when it is allowed. */
function importFix(file: string, specifier: string): string | null {
  if (/^\.\.?(\/|$)/.test(specifier)) {
    const target = posix.join(posix.dirname(file), specifier);
    if (ALLOWED_GENERATED.includes(target)) return null;
    if (target === "generated/schema.ts") return DB_FIX;
    if (!/^src\/(handlers|lib)\//.test(target)) return GENERAL_FIX;
    // Tests may import anything, so importing one would be a way around this check.
    return isTestFile(target) ? "Move the shared code to a file in `src/lib/`" : null;
  }
  if (DATABASE.test(specifier)) return DB_FIX;
  if (NETWORK.test(specifier)) return HTTP_FIX;
  const allowed = isBuiltin(specifier)
    ? ALLOWED_BUILTINS.includes(specifier.replace(/^node:/, ""))
    : ALLOWED_PACKAGES.includes(specifier);
  return allowed ? null : GENERAL_FIX;
}

export function isTestFile(file: string): boolean {
  return /\.test\.[a-z]+$/.test(file);
}

/** The name in `object.name` is not a global. */
function isMember(previous: Token | undefined): boolean {
  return previous?.kind === SyntaxKind.DotToken || previous?.kind === SyntaxKind.QuestionDotToken;
}

/** The name in `{ name: value }`. */
function isKey(previous: Token | undefined, next: Token | undefined): boolean {
  return (
    next?.kind === SyntaxKind.ColonToken &&
    (previous?.kind === SyntaxKind.OpenBraceToken ||
      previous?.kind === SyntaxKind.CommaToken ||
      previous?.kind === SyntaxKind.SemicolonToken)
  );
}

function isName({ kind }: Token): boolean {
  // `require` and `global` are keywords in some places and names in others.
  return (
    kind === SyntaxKind.Identifier ||
    kind === SyntaxKind.RequireKeyword ||
    kind === SyntaxKind.GlobalKeyword
  );
}
