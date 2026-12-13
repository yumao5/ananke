// The shape of every error anankec reports. docs/errors.md documents the codes.

/** 1-based line and column; columns count Unicode code points. */
export type Position = { line: number; col: number };

export type Diagnostic = {
  code: string;
  severity: "error" | "warning";
  file: string;
  line: number;
  col: number;
  /** Name of the declaration the problem is in, or "" when it is outside any declaration. */
  symbol: string;
  message: string;
  fix: string;
};

/** Orders by file, then by position. */
export function compareDiagnostics(a: Diagnostic, b: Diagnostic): number {
  if (a.file !== b.file) return a.file < b.file ? -1 : 1;
  return a.line - b.line || a.col - b.col || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);
}
