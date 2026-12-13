// Decides whether a project solves a task. Nothing here asks a person or a model.
import { spawnSync } from "node:child_process";
import { copyFileSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathOf, REPOSITORY, type Task } from "./tasks.ts";

export type Grade =
  | { passed: true }
  | {
      passed: false;
      /** The first step that failed. */
      step: "anankec check" | "tsc" | "tests" | "contracts" | "hidden tests";
      /** What the agent gets to read in the next round. */
      feedback: string;
    };

/** Set when the tests of the grader run, and not in an evaluation. */
const { VITEST } = process.env;

/** Runs a program with the tools of the project first, then those of this repository. */
export function run(root: string, command: string, ...args: string[]) {
  // Not the variables of a surrounding test run, which would change the one that is started here.
  const { PATH, ...env } = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("VITEST") && name !== "TEST"),
  );
  const bins = [
    join(root, "node_modules/.bin"),
    join(REPOSITORY, "packages/compiler/node_modules/.bin"),
    join(REPOSITORY, "node_modules/.bin"),
  ];
  const { status, stdout, stderr } = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    env: {
      ...env,
      NODE_ENV: "test",
      NO_COLOR: "1",
      VITEST_MAX_WORKERS: VITEST === undefined ? "2" : "1",
      PATH: [...bins, PATH].join(":"),
    },
  });
  return { passed: status === 0, output: `${stdout ?? ""}${stderr ?? ""}` };
}

// Not through node_modules/.bin, where run.ts puts a program that counts the agent's own checks.
const ANANKEC = join(REPOSITORY, "packages/compiler/src/cli.ts");
const HIDDEN = "src/grade.test.ts";
// The tests of the grader run known projects many times. There the test files may share modules, which
// saves most of the time. An agent's tests are run as `pnpm verify` runs them.
const SHARED = join(REPOSITORY, "packages/compiler/test/support/shared.config.ts");
const FAST = VITEST === undefined ? [] : ["--config", SHARED];
/** The end of a long output has the summary; the beginning has the first error. */
const shorten = (text: string) =>
  text.length <= 6000 ? text : `${text.slice(0, 3000)}\n...\n${text.slice(-3000)}`;

export function grade(task: Task, root: string): Grade {
  const check = run(root, process.execPath, ANANKEC, "check");
  if (!check.passed) return fail("anankec check", check.output);
  const types = run(root, "tsc");
  if (!types.passed) return fail("tsc", types.output);
  if (!task.changesContracts && contracts(root) !== contracts(join(REPOSITORY, EXAMPLE))) {
    return fail("contracts", "This task does not need a change in ananke/contracts/. Undo it.");
  }
  const tests = run(root, "vitest", "run", ...FAST);
  if (!tests.passed) return fail("tests", tests.output);
  return gradeHidden(task, root);
}

const EXAMPLE = "examples/invoicing";

function contracts(root: string): string {
  const directory = join(root, "ananke/contracts");
  const files = readdirSync(directory).filter((file) => file.endsWith(".ananke"));
  return files
    .sort()
    .map((file) => `${file}\n${readFileSync(join(directory, file), "utf8")}`)
    .join("\n");
}

/** Only the tests that the agent does not see. Names them when they fail, but not their code. */
export function gradeHidden(task: Task, root: string): Grade {
  copyFileSync(pathOf(task, "grade.test.ts"), join(root, HIDDEN));
  try {
    const { passed, output } = run(root, "vitest", "run", HIDDEN, ...FAST);
    if (passed) return { passed };
    const names = [...output.matchAll(/FAIL +\S+ > (.+)/g)].map(([, name = ""]) => `- ${name}`);
    return fail(
      "hidden tests",
      `The project passes its own checks, but does not do what the task asks. These acceptance tests fail:\n${[...new Set(names)].join("\n")}`,
    );
  } finally {
    rmSync(join(root, HIDDEN));
  }
}

function fail(step: Exclude<Grade, { passed: true }>["step"], output: string): Grade {
  return { passed: false, step, feedback: shorten(output) };
}
