// Checks on the TypeScript files of a project: L040 and L041.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { SourceFile } from "../ast.ts";
import { createModel } from "../codegen/model.ts";
import { compareDiagnostics, type Diagnostic } from "../diagnostics.ts";
import { hasRealTest } from "./business-tests.ts";
import { checkImports, isTestFile } from "./imports.ts";

/** Every file must have parsed, because the declarations say which handlers there are. */
export function checkHandlers(root: string, files: readonly SourceFile[]): Diagnostic[] {
  const { endpoints, listeners } = createModel(files, []);
  const handlers = [...endpoints, ...listeners];
  const locations = new Map(
    files.flatMap(({ file, declarations }) => declarations.map((decl) => [decl, file] as const)),
  );
  const names = new Map(handlers.map(({ decl, path }) => [`${path}.ts`, decl.name.text]));
  const sources = readSources(root);

  const untested = handlers.flatMap(({ decl, path }): Diagnostic[] => {
    const testFile = `${path}.test.ts`;
    const text = sources.get(testFile);
    if (text !== undefined && hasRealTest(text)) return [];
    const { text: symbol, pos } = decl.name;
    return [
      {
        code: "L040",
        severity: "error",
        file: locations.get(decl) ?? "",
        ...pos,
        symbol,
        message:
          text === undefined
            ? `The ${decl.kind} \`${symbol}\` has no business test: ${testFile} does not exist`
            : `The ${decl.kind} \`${symbol}\` has no business test: ${testFile} has no test that runs`,
        fix:
          text === undefined
            ? `Run \`anankec build\` to create ${testFile}, then replace its \`test.todo\` with a test`
            : `Write \`test("...", async () => { ... })\` in ${testFile}, as its comment shows`,
      },
    ];
  });

  const imports = [...sources].flatMap(([file, text]) =>
    isTestFile(file)
      ? []
      : checkImports(file, text).map(
          ({ pos, message, fix }): Diagnostic => ({
            code: "L041",
            severity: "error",
            file,
            ...pos,
            symbol: names.get(file) ?? "",
            message,
            fix,
          }),
        ),
  );
  return [...untested, ...imports].sort(compareDiagnostics);
}

/** The code under src/handlers and src/lib by path, relative to the root and with `/`. */
function readSources(root: string): Map<string, string> {
  const directories = ["src/handlers", "src/lib"]
    .map((directory) => join(root, directory))
    .filter((directory) => statSync(directory, { throwIfNoEntry: false })?.isDirectory() === true);
  return new Map(
    directories
      .flatMap((directory) => readdirSync(directory, { recursive: true, withFileTypes: true }))
      // Links too: what they point to is checked as if it were here.
      .filter((entry) => !entry.isDirectory() && /\.[cm]?[jt]sx?$/.test(entry.name))
      .map((entry) => join(entry.parentPath, entry.name))
      .map((path) => [relative(root, path).split(sep).join("/"), readFileSync(path, "utf8")]),
  );
}
