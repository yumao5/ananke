// Splits TypeScript into tokens with the scanner of the TypeScript compiler. A scanner alone cannot
// tell a regular expression from a division, or where a template string continues; this can, well
// enough for code that is not trying to fool it.
import { SyntaxKind } from "typescript/unstable/ast";
import { createScanner } from "typescript/unstable/ast/scanner";
import type { Position } from "../diagnostics.ts";

/** `value` is the text of a string, or a name with escapes such as f resolved. */
export type Token = { kind: SyntaxKind; value: string; start: number };

export function tokenize(text: string): Token[] {
  const scanner = createScanner(true);
  scanner.setText(text);
  const tokens: Token[] = [];
  /** For each open template string, the number of braces open inside its current ${ }. */
  const templates: number[] = [];
  for (;;) {
    let kind = scanner.scan();
    const depth = templates.at(-1);
    if (kind === SyntaxKind.EndOfFile) return tokens;
    if (kind === SyntaxKind.SlashToken || kind === SyntaxKind.SlashEqualsToken) {
      if (!endsExpression(tokens.at(-1))) kind = scanner.reScanSlashToken();
    } else if (kind === SyntaxKind.TemplateHead) {
      templates.push(0);
    } else if (depth !== undefined && kind === SyntaxKind.OpenBraceToken) {
      templates[templates.length - 1] = depth + 1;
    } else if (depth !== undefined && kind === SyntaxKind.CloseBraceToken) {
      if (depth > 0) {
        templates[templates.length - 1] = depth - 1;
      } else {
        kind = scanner.reScanTemplateToken(false);
        if (kind === SyntaxKind.TemplateTail) templates.pop();
      }
    }
    tokens.push({ kind, value: scanner.getTokenValue(), start: scanner.getTokenStart() });
  }
}

export function positionAt(text: string, offset: number): Position {
  const lines = text.slice(0, offset).split("\n");
  return { line: lines.length, col: [...(lines.at(-1) ?? "")].length + 1 };
}

/** After an expression, a slash divides; anywhere else it starts a regular expression. */
function endsExpression(token: Token | undefined): boolean {
  switch (token?.kind) {
    case SyntaxKind.Identifier:
    case SyntaxKind.NumericLiteral:
    case SyntaxKind.BigIntLiteral:
    case SyntaxKind.StringLiteral:
    case SyntaxKind.NoSubstitutionTemplateLiteral:
    case SyntaxKind.TemplateTail:
    case SyntaxKind.RegularExpressionLiteral:
    case SyntaxKind.CloseParenToken:
    case SyntaxKind.CloseBracketToken:
    case SyntaxKind.CloseBraceToken:
    case SyntaxKind.ThisKeyword:
    case SyntaxKind.TrueKeyword:
    case SyntaxKind.FalseKeyword:
    case SyntaxKind.NullKeyword:
      return true;
    default:
      return false;
  }
}
