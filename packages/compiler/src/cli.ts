#!/usr/bin/env node
// anankec entry point.
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { type AddOptions, parseArguments, UsageError } from "./arguments.ts";
import { checkHandlers } from "./boundary/index.ts";
import { generate, type Output } from "./codegen/index.ts";
import { createModel } from "./codegen/model.ts";
import { describeProject, formatProject } from "./describe.ts";
import { compareDiagnostics, type Diagnostic } from "./diagnostics.ts";
import { readManual, readRecipe } from "./docs.ts";
import { errorCodes, explain, readErrorReference } from "./explain.ts";
import {
  changedContracts,
  checkContracts,
  checkGenerated,
  LOCK_FILE,
  lockContracts,
  staleFiles,
} from "./hashes.ts";
import { COMPILER_VERSION } from "./index.ts";
import { analyzeProject, ProjectError, readProject, type Source } from "./project.ts";
import { firstTest, nextSteps, planAdd } from "./scaffold/add.ts";
import { createProject } from "./scaffold/init.ts";

const USAGE = `Usage:
  anankec init [path]             Create a small project that runs and passes its tests
  anankec check [path] [--json]   Check the .ananke files and handlers of a project (default: here)
  anankec build [path]            Check the declarations, then write generated/ and missing handlers
  anankec contract accept [path]  Accept the changes in ananke/contracts/ by updating ananke.lock
  anankec describe [path] [--json]  Show the modules, entities, endpoints and events of a project
  anankec explain <code>          Explain an error code, with a failing and a fixed example
  anankec docs --agent            Print the manual for coding agents
  anankec docs [recipe]           List the recipes, or print one
  anankec --version

In the project root, with texts as in an .ananke file:
  anankec add module <name>
  anankec add entity <Name> "<field>: <Type>"... --module <owner> [--global]
  anankec add endpoint <name> <METHOD> <path> --module <name> (--policy <name> | --public)
      [--input "id: Id<Invoice>"] --output <Type> [--errors "NotFound | Other"]
      [--uses "db, email"] [--emits <Event>]
  anankec add listener <name> --on <Event> --module <name> [--uses "db, email"]

Exit codes: 0 no errors, 1 errors found, 2 anankec could not run.
`;

function run(args: string[]): number {
  const { command, rest, json, version, help, agent, add } = parseArguments(args);
  if (version) return print(`anankec ${COMPILER_VERSION}\n`);
  if (help) return print(USAGE);
  if (command === undefined) throw new UsageError("expected a command");
  if (command === "add") {
    if (json) throw new UsageError("`anankec add` has no --json output");
    return addDeclaration(resolve("."), rest, add);
  }
  if (command === "contract" && rest.shift() !== "accept") {
    throw new UsageError("use `anankec contract accept`");
  }
  const [argument, ...extra] = rest;
  if (extra.length > 0) throw new UsageError(`unexpected argument \`${extra[0]}\``);

  switch (command) {
    case "init": {
      if (json) throw new UsageError("`anankec init` has no --json output");
      return print(initProject(resolve(argument ?? "."), argument));
    }
    case "check":
    case "build":
    case "contract": {
      const root = resolve(argument ?? ".");
      if (command !== "check" && json) {
        throw new UsageError(
          `\`anankec ${command}\` has no --json output; use \`anankec check --json\``,
        );
      }
      const project = readProject(root);
      const { sources } = project;
      const { files, modules, diagnostics } = analyzeProject(project);
      // The rest comes after the declarations: its fixes need a build, which needs those to be right.
      if (diagnostics.length === 0) {
        if (command === "contract") return print(acceptContracts(root, sources));
        const output = generate(files, modules);
        if (command === "build") {
          const { report, kept } = writeOutput(root, output);
          print(report);
          return kept ? 1 : 0;
        }
        diagnostics.push(
          ...checkContracts(root, sources),
          ...checkGenerated(root, output.generated),
          ...checkHandlers(root, files),
        );
        diagnostics.sort(compareDiagnostics);
      }
      print(
        json
          ? `${JSON.stringify(diagnostics, null, 2)}\n`
          : formatReport(diagnostics, sources.length),
      );
      return diagnostics.some(({ severity }) => severity === "error") ? 1 : 0;
    }
    case "describe": {
      const { files, modules, diagnostics } = analyzeProject(readProject(resolve(argument ?? ".")));
      if (diagnostics.length > 0) {
        throw new ProjectError(
          "the declarations have errors. Run `anankec check` and fix them first",
        );
      }
      const map = describeProject(createModel(files, modules));
      return print(json ? `${JSON.stringify(map, null, 2)}\n` : formatProject(map));
    }
    case "docs": {
      if (json) throw new UsageError("`anankec docs` has no --json output");
      if (agent && argument !== undefined) throw new UsageError("use --agent without a recipe");
      return print(agent ? readManual() : readRecipe(argument));
    }
    case "explain": {
      if (json) throw new UsageError("`anankec explain` has no --json output");
      if (argument === undefined) throw new UsageError("expected an error code, such as L002");
      const reference = readErrorReference();
      const section = explain(argument, reference);
      if (section === null) {
        const codes = errorCodes(reference).join(", ");
        throw new UsageError(`unknown error code \`${argument}\`. The codes are ${codes}`);
      }
      return print(section);
    }
    default:
      throw new UsageError(`unknown command \`${command}\``);
  }
}

/** Adds a declaration with everything that belongs to it, or reports its errors. */
function addDeclaration(root: string, args: string[], options: AddOptions): number {
  const before = readProject(root);
  const problems = analyzeProject(before).diagnostics;
  if (problems.length > 0) {
    print(`${formatReport(problems, before.sources.length)}Nothing was added. Fix these first.\n`);
    return 1;
  }
  const plan = planAdd(before, args, options);
  const { files, modules, diagnostics } = analyzeProject(plan.project);
  if (diagnostics.length > 0) {
    const report = formatReport(diagnostics, plan.project.sources.length);
    print(`${report}\nNothing was added. The declaration was:\n\n${plan.declaration}`);
    return 1;
  }

  const [kind = "", name = ""] = args;
  const output = generate(files, modules);
  const test = firstTest(files, modules, name);
  if (test !== null) output.stubs.set(...test);
  // Changes from before this command are not accepted with it.
  const wasAccepted = changedContracts(root, before.sources).length === 0;
  for (const [path, text] of plan.files) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const { report: built, kept } = writeOutput(root, output);
  let accepted = "";
  if (plan.changesContract) {
    accepted = wasAccepted
      ? acceptContracts(root, plan.project.sources)
      : "ananke/contracts/ also has other changes, so ananke.lock was not updated: run `anankec contract accept`.\n";
  }
  const steps = nextSteps(kind, name, options.module);
  print(
    `${[...plan.files.keys()].map((path) => `Changed ${path}\n`).join("")}${plan.notes.map((note) => `${note}\n`).join("")}${built}${accepted}\nNext:\n${steps.map((step) => `  ${step}\n`).join("")}`,
  );
  return kept ? 1 : 0;
}

/** Creates a project, already built, and returns what to do next. */
function initProject(root: string, argument: string | undefined): string {
  const created = createProject(root);
  const project = readProject(root);
  const { files, modules } = analyzeProject(project);
  writeOutput(root, generate(files, modules));
  acceptContracts(root, project.sources);
  const steps = [
    ...(argument === undefined ? [] : [`cd ${argument}`]),
    "pnpm install",
    "pnpm verify   # checks the declarations, the types and the tests",
    "pnpm dev      # runs the API on this computer",
  ];
  return `${created.map((path) => `Created ${path}\n`).join("")}Created generated/ and ${LOCK_FILE}\n\nNext:\n${steps.map((step) => `  ${step}\n`).join("")}`;
}

/** Updates ananke.lock and returns which contracts changed. */
function acceptContracts(root: string, sources: readonly Source[]): string {
  const changes = changedContracts(root, sources);
  if (changes.length === 0) return `${LOCK_FILE} is up to date.\n`;
  writeFileSync(join(root, LOCK_FILE), lockContracts(sources));
  const list = changes.map(({ file, change }) => `Accepted: ${file} ${change}\n`).join("");
  return `${list}Updated ${LOCK_FILE}. Commit it together with the contracts; a person must review both.\n`;
}

/**
 * Writes generated/ and the missing stubs, and returns what it did. `kept` says that edited files of
 * the last build are still there, which the report explains.
 */
function writeOutput(
  root: string,
  { generated, stubs }: Output,
): { report: string; kept: boolean } {
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  // Before the new manifest replaces the old one, which knows the files of the last build.
  const { unchanged, edited } = staleFiles(root, generated);
  for (const path of unchanged) rmSync(join(root, path));
  for (const [path, text] of generated) write(path, text);
  const missing = [...stubs].filter(([path]) => !existsSync(join(root, path)));
  for (const [path, text] of missing) write(path, text);
  const created = missing.map(([path]) => `Created ${path}\n`).join("");
  const size = [...generated.keys()].filter((path) => path.startsWith("generated/")).length;
  const problems = edited.length === 0 ? "" : `\n${formatReport(edited, edited.length)}`;
  return {
    report: `Wrote ${count(size, "file")} to generated/.\n${created}${problems}`,
    kept: edited.length > 0,
  };
}

function formatReport(diagnostics: Diagnostic[], fileCount: number): string {
  if (diagnostics.length === 0) return `No errors in ${count(fileCount, "file")}.\n`;
  const blocks = diagnostics.map(({ file, line, col, severity, code, symbol, message, fix }) => {
    const where = symbol === "" ? "" : ` (in ${symbol})`;
    return `${file}:${line}:${col} ${severity} ${code}${where}\n  ${message}\n  Fix: ${fix.replaceAll("\n", "\n  ")}\n`;
  });
  const example = diagnostics[0]?.code ?? "";
  const summary = `${count(diagnostics.length, "error")} in ${count(new Set(diagnostics.map(({ file }) => file)).size, "file")}.`;
  return `${blocks.join("\n")}\n${summary} Run \`anankec explain ${example}\` for an example of a fix.\n`;
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

function print(text: string): 0 {
  process.stdout.write(text);
  return 0;
}

try {
  process.exitCode = run(process.argv.slice(2));
} catch (error) {
  if (error instanceof UsageError) {
    process.stderr.write(`anankec: ${error.message}\n\n${USAGE}`);
  } else if (error instanceof ProjectError) {
    process.stderr.write(`anankec: ${error.message}\n`);
  } else {
    throw error;
  }
  process.exitCode = 2;
}
