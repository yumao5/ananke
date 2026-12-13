// L003 for names that differ in Ananke but become the same type, table or file in the generated code.
import type { Name, SourceFile } from "../ast.ts";
import { tableName, typeName } from "../codegen/naming.ts";
import type { Reporter } from "./symbols.ts";

export function checkGeneratedNames(files: readonly SourceFile[], reporter: Reporter): void {
  const types = new Map<string, string>();
  const tables = new Map<string, string>();
  const handlers = new Map<string, string>();
  for (const name of ["Tenant", "User"]) tables.set(tableName(name), name);
  for (const name of ["Money", "Json", "Tenant", "User"]) types.set(name, name);

  const claim = (
    taken: Map<string, string>,
    generated: string,
    what: string,
    name: Name,
    file: string,
  ): boolean => {
    const other = taken.get(generated);
    // The same name twice is a plain duplicate, which the symbol table reports.
    if (other !== undefined && other !== name.text) {
      reporter(file, name.text)(
        "L003",
        name.pos,
        `\`${other}\` and \`${name.text}\` would both generate the ${what} \`${generated}\``,
        `Rename \`${name.text}\``,
      );
      return false;
    }
    taken.set(generated, name.text);
    return true;
  };

  /** Endpoints and listeners share the types in context.ts and the names of their files. */
  const claimHandler = (name: Name, file: string): boolean =>
    claim(handlers, `${typeName(name.text)}Handler`, "type", name, file) &&
    // Some file systems do not distinguish upper and lower case.
    claim(handlers, `${name.text.toLowerCase()}.ts`, "file", name, file);

  for (const { file, declarations } of files) {
    for (const declaration of declarations) {
      switch (declaration.kind) {
        case "entity":
          if (claim(tables, tableName(declaration.name.text), "table", declaration.name, file)) {
            claim(types, typeName(declaration.name.text), "type", declaration.name, file);
          }
          break;
        case "event":
          claim(types, typeName(declaration.name.text), "type", declaration.name, file);
          break;
        case "endpoint": {
          const prefix = typeName(declaration.name.text);
          if (claimHandler(declaration.name, file)) {
            claim(types, `${prefix}Input`, "type", declaration.name, file);
            claim(types, `${prefix}Output`, "type", declaration.name, file);
          }
          break;
        }
        case "listener":
          claimHandler(declaration.name, file);
          break;
      }
    }
  }
}
