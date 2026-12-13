// The evaluation itself: every task fails at the start and passes with its solution. No agent runs.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Agent, evaluate, type Outcome, summarize } from "../evaluate.ts";
import { grade, gradeHidden, run } from "../grade.ts";
import { apply, createStart, REPOSITORY, TASKS, type Task } from "../tasks.ts";

// Inside the compiler package, so that the projects find its dependencies without an installation.
let directory = "";
beforeAll(() => {
  const parent = join(REPOSITORY, "packages/compiler/.tmp");
  mkdirSync(parent, { recursive: true });
  directory = mkdtempSync(join(parent, "evals-"));
});
afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

const start = (task: Task, name: string) => {
  const root = join(directory, name);
  createStart(task, root);
  return root;
};
const anankec = (root: string, ...args: string[]) =>
  run(root, process.execPath, join(REPOSITORY, "packages/compiler/src/cli.ts"), ...args);
/** What a good agent does. */
const solve = (task: Task, root: string) => {
  apply(task, "solution", root);
  expect(anankec(root, "build")).toMatchObject({ passed: true });
  if (task.changesContracts) expect(anankec(root, "contract", "accept").passed).toBe(true);
};
const taskOf = (id: string) => {
  const task = TASKS.find((candidate) => candidate.id === id);
  if (task === undefined) throw new Error(`No task ${id}`);
  return task;
};

describe.each(TASKS.map((task) => [task.id, task] as const))("%s", (id, task) => {
  test("is not solved at the start, and is with the solution", () => {
    const root = start(task, id);
    expect(gradeHidden(task, root).passed).toBe(false);
    // Only the task with an error has one at the start.
    expect(anankec(root, "check").passed).toBe(id !== "fix-error");
    solve(task, root);
    expect(grade(task, root)).toEqual({ passed: true });
    expect(existsSync(join(root, "src/grade.test.ts"))).toBe(false);
  }, 300_000);
});

test("a change of the contracts that the task does not need is not accepted", () => {
  const task = taskOf("add-endpoint");
  const root = start(task, "contracts");
  writeFileSync(join(root, "ananke/contracts/extra.ananke"), "event Extra {}\n");
  solve(task, root);
  anankec(root, "contract", "accept");
  expect(grade(task, root)).toMatchObject({ passed: false, step: "contracts" });
}, 300_000);

test("a wrong type and a failing test of the project are not accepted", () => {
  const task = taskOf("add-endpoint");
  const root = start(task, "steps");
  solve(task, root);
  writeFileSync(join(root, "src/lib/wrong.ts"), 'export const wrong: number = "1";\n');
  expect(grade(task, root)).toMatchObject({ passed: false, step: "tsc" });
  rmSync(join(root, "src/lib/wrong.ts"));
  const failing = 'import { expect, test } from "vitest";\ntest("no", () => expect(1).toBe(2));\n';
  writeFileSync(join(root, "src/lib/failing.test.ts"), failing);
  expect(grade(task, root)).toMatchObject({ passed: false, step: "tests" });
}, 300_000);

describe("evaluate", () => {
  const run1 = async (name: string, agent: Agent) => {
    const root = start(taskOf("add-endpoint"), name);
    return evaluate(taskOf("add-endpoint"), root, join(directory, `${name}.log`), agent);
  };
  const ownCheck = (root: string) => run(root, "anankec", "check");

  test("counts the rounds and gives the agent what failed", async () => {
    const task = taskOf("add-endpoint");
    const messages: string[] = [];
    const outcome = await run1("rounds", async (root, message, round) => {
      messages.push(message);
      if (round === 1) {
        expect(ownCheck(root).passed).toBe(true); // before any change, so it does not count
        writeFileSync(join(root, "ananke/billing/extra.ananke"), "endpoint x\n");
        expect(ownCheck(root).passed).toBe(false);
      } else {
        rmSync(join(root, "ananke/billing/extra.ananke"));
        solve(task, root);
        expect(ownCheck(root).passed).toBe(true);
      }
      return { tokens: 10, costUsd: 0.5 };
    });
    expect(outcome).toMatchObject({
      task: "add-endpoint",
      passed: true,
      rounds: 2,
      firstCheckPassed: false,
      tokens: 20,
      costUsd: 1,
      failures: ["anankec check"],
    });
    expect(messages[0]).toContain("`get_invoice`");
    expect(messages[0]).toContain("anankec docs --agent");
    expect(messages[1]).toContain("extra.ananke:1");
  }, 300_000);

  test("stops after three rounds, and names the hidden tests without their code", async () => {
    const messages: string[] = [];
    const outcome = await run1("lazy", async (_root, message) => {
      messages.push(message);
      return { tokens: 1, costUsd: 0 };
    });
    expect(outcome).toMatchObject({
      passed: false,
      rounds: 3,
      firstCheckPassed: null,
      failures: ["hidden tests", "hidden tests", "hidden tests"],
    });
    expect(messages[1]).toContain("- returns the invoice to every role");
    expect(messages[1]).not.toContain("expect(");
  }, 300_000);
});

test("the summary has the three numbers of the plan", () => {
  const outcome = (
    passed: boolean,
    rounds: number,
    first: boolean | null,
    tokens: number,
  ): Outcome => ({
    task: "t",
    passed,
    rounds,
    firstCheckPassed: first,
    tokens,
    costUsd: 0,
    seconds: 0,
    failures: [],
  });
  expect(
    summarize([
      outcome(true, 1, true, 100),
      outcome(true, 2, false, 200),
      outcome(false, 3, null, 600),
      outcome(true, 3, true, 300),
    ]),
  ).toEqual({
    tasks: 4,
    passedShare: 0.75,
    firstCheckShare: 0.5,
    averageRounds: 2,
    averageTokens: 300,
  });
});
