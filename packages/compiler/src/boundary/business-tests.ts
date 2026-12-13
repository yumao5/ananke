// L040: whether a test file has a test that runs.
import { SyntaxKind } from "typescript/unstable/ast";
import { tokenize } from "./tokens.ts";

/** `test(...)` and `it(...)`, also with `.each`, `.for` or `.concurrent`; not `.todo` or `.skip`. */
export function hasRealTest(text: string): boolean {
  const tokens = tokenize(text);
  return tokens.some(({ kind, value }, i) => {
    if (kind !== SyntaxKind.Identifier || !["test", "it"].includes(value)) return false;
    if (tokens[i - 1]?.kind === SyntaxKind.DotToken) return false;
    const next = tokens[i + 1];
    if (next?.kind === SyntaxKind.OpenParenToken) return true;
    return (
      next?.kind === SyntaxKind.DotToken &&
      ["each", "for", "concurrent"].includes(tokens[i + 2]?.value ?? "")
    );
  });
}
