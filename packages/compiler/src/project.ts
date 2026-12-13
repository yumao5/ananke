// Finds, reads and checks the .ananke files of a project.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { SourceFile } from "./ast.ts";
import { check } from "./checker/index.ts";
import { checkModules } from "./checker/modules.ts";
import { compareDiagnostics, type Diagnostic } from "./diagnostics.ts";
import { MODULES_FILE, type Module } from "./modules.ts";
import { parse } from "./parser.ts";

/** The project cannot be checked at all, for example because `ananke/` is missing. */
export class ProjectError extends Error {}

export type Source = { file: string; bytes: Uint8Array };

/** `modules` is the content of ananke.modules.yaml, or null when there is none. */
export type Project = { sources: Source[]; modules: string | null };

/** Reads every .ananke file under `<root>/ananke`. File names are relative to the root, with `/`. */
export function readProject(root: string): Project {
  const directory = join(root, "ananke");
  if (statSync(directory, { throwIfNoEntry: false })?.isDirectory() !== true) {
    throw new ProjectError(
      `no \`ananke\` directory in ${root}. Run anankec from the project root, or pass the root: anankec check <path>`,
    );
  }
  const sources = readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ananke"))
    .map((entry) => join(entry.parentPath, entry.name))
    .map((path) => ({
      file: relative(root, path).split(sep).join("/"),
      bytes: readFileSync(path),
    }))
    .sort((a, b) => (a.file < b.file ? -1 : 1));
  if (sources.length === 0) throw new ProjectError(`no .ananke files in ${directory}`);
  const modules = join(root, MODULES_FILE);
  return { sources, modules: existsSync(modules) ? readFileSync(modules, "utf8") : null };
}

/**
 * Parses and checks the declarations of a project, without its modules. The semantic checks run only when every file parses: a
 * declaration lost to a syntax error would otherwise be reported as undefined wherever it is used.
 */
export function checkProject(sources: readonly Source[]): Diagnostic[] {
  return analyzeSources(sources).diagnostics;
}

/** Checks the declarations and then the modules. Also returns both, for code generation. */
export function analyzeProject({ sources, modules: text }: Project): {
  files: SourceFile[];
  modules: Module[];
  diagnostics: Diagnostic[];
} {
  const { files, diagnostics } = analyzeSources(sources);
  if (diagnostics.length > 0) return { files, modules: [], diagnostics };
  return { files, ...checkModules(files, text) };
}

function analyzeSources(sources: readonly Source[]): {
  files: SourceFile[];
  diagnostics: Diagnostic[];
} {
  const results = sources.map(({ file, bytes }) => {
    // Invalid bytes become U+FFFD here, so that the error can say where they are.
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
    return isUtf8(bytes)
      ? parse(text, file)
      : { ast: { file, declarations: [] }, diagnostics: [encodingError(text, file)] };
  });
  const syntaxErrors = results.flatMap(({ diagnostics }) => diagnostics);
  const files = results.map(({ ast }) => ast);
  return {
    files,
    diagnostics: syntaxErrors.length > 0 ? syntaxErrors.sort(compareDiagnostics) : check(files),
  };
}

function isUtf8(bytes: Uint8Array): boolean {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

function encodingError(text: string, file: string): Diagnostic {
  const before = text.slice(0, Math.max(0, text.indexOf("�"))).split("\n");
  return {
    code: "L001",
    severity: "error",
    file,
    line: before.length,
    col: [...(before.at(-1) ?? "")].length + 1,
    symbol: "",
    message: "Expected UTF-8 text, found bytes that are not valid UTF-8",
    fix: "Save the file as UTF-8",
  };
}
