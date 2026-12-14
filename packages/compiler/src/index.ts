// Public entry of @anankejs/compiler.
export type * from "./ast.ts";
export { check } from "./checker/index.ts";
export { generate } from "./codegen/index.ts";
export type { Diagnostic, Position } from "./diagnostics.ts";
export { type ParseResult, parse } from "./parser.ts";
export {
  analyzeProject,
  checkProject,
  type Project,
  ProjectError,
  readProject,
  type Source,
} from "./project.ts";
export const COMPILER_VERSION = "0.1.0-alpha.1";
