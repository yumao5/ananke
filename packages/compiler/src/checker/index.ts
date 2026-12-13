// Semantic checks over a whole project: L002 to L031. Every file must have parsed without errors.
import type { SourceFile } from "../ast.ts";
import { compareDiagnostics, type Diagnostic } from "../diagnostics.ts";
import { checkEndpoint, checkListener, checkRoutes } from "./endpoints.ts";
import { checkEntity, checkEvent } from "./entities.ts";
import { checkGeneratedNames } from "./generated-names.ts";
import { checkPolicy } from "./policies.ts";
import { buildSymbols, type Reporter } from "./symbols.ts";

export function check(files: readonly SourceFile[]): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const reporter: Reporter =
    (file, symbol) =>
    (code, { line, col }, message, fix) => {
      diagnostics.push({ code, severity: "error", file, line, col, symbol, message, fix });
    };

  const symbols = buildSymbols(files, reporter);
  checkRoutes(files, reporter);
  checkGeneratedNames(files, reporter);
  for (const { file, declarations } of files) {
    for (const declaration of declarations) {
      // Roles are checked while building the symbol table.
      if (declaration.kind === "roles") continue;
      const report = reporter(file, declaration.name.text);
      switch (declaration.kind) {
        case "entity":
          checkEntity(declaration, symbols, report);
          break;
        case "event":
          checkEvent(declaration, symbols, report);
          break;
        case "policy":
          checkPolicy(declaration, symbols, report);
          break;
        case "endpoint":
          checkEndpoint(declaration, symbols, report);
          break;
        case "listener":
          checkListener(declaration, symbols, report);
          break;
      }
    }
  }
  return diagnostics.sort(compareDiagnostics);
}
