// Lets an agent work on a task for up to three rounds and measures how it goes.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Grade, grade } from "./grade.ts";
import { promptOf, REPOSITORY, type Task } from "./tasks.ts";

export const MAX_ROUNDS = 3;

/** One turn of the agent in the project. `round` starts at 1; later ones continue the first. */
export type Agent = (
  root: string,
  message: string,
  round: number,
) => Promise<{ tokens: number; costUsd: number }>;

export type Outcome = {
  task: string;
  passed: boolean;
  /** Rounds until everything passed, or the maximum. */
  rounds: number;
  /** Whether the first `anankec check` after a change had no errors; null when there was none. */
  firstCheckPassed: boolean | null;
  /** Everything that the model read and wrote, including what came from the cache. */
  tokens: number;
  costUsd: number;
  seconds: number;
  /** The step that failed in each round that did not pass. */
  failures: string[];
};

const INTRODUCTION = `You are in the root of an Ananke project. Before anything else, read the manual that \`pnpm exec anankec docs --agent\` prints. Do not look for other documentation, and do not read files outside this directory. Work until \`pnpm verify\` passes. Nobody can answer questions.

The task:

`;

/** \`log\` is a file outside the project, for the results of the agent's own \`anankec check\`s. */
export async function evaluate(
  task: Task,
  root: string,
  log: string,
  agent: Agent,
): Promise<Outcome> {
  countChecks(root, log);
  const start = performance.now();
  const failures: string[] = [];
  let tokens = 0;
  let costUsd = 0;
  let message = INTRODUCTION + promptOf(task);
  let result: Grade = { passed: false, step: "anankec check", feedback: "" };
  let rounds = 0;
  while (rounds < MAX_ROUNDS && !result.passed) {
    rounds += 1;
    const used = await agent(root, message, rounds);
    tokens += used.tokens;
    costUsd += used.costUsd;
    result = grade(task, root);
    if (result.passed) break;
    failures.push(result.step);
    message = `The task is not done yet: ${result.step} failed.\n\n${result.feedback}`;
  }
  return {
    task: task.id,
    passed: result.passed,
    rounds,
    firstCheckPassed: firstCheck(log),
    tokens,
    costUsd,
    seconds: Math.round((performance.now() - start) / 1000),
    failures,
  };
}

/** Puts a program in the place of anankec that also writes down the result of each check. */
function countChecks(root: string, log: string): void {
  const bin = join(root, "node_modules/.bin");
  mkdirSync(bin, { recursive: true });
  const path = join(bin, "anankec");
  rmSync(path, { force: true });
  const settings = { root, log, unchanged: hashOf(root) };
  writeFileSync(
    path,
    `#!/usr/bin/env node
import(${JSON.stringify(join(REPOSITORY, "evals/evaluate.ts"))}).then(({ runAnankec }) => runAnankec(${JSON.stringify(settings)}));
`,
    { mode: 0o755 },
  );
}

/** What the program in node_modules/.bin runs. */
export async function runAnankec(settings: { root: string; log: string; unchanged: string }) {
  if (process.argv[2] === "check" && hashOf(settings.root) !== settings.unchanged) {
    process.on("exit", (code) => {
      writeFileSync(settings.log, `${code === 0 ? "passed" : "failed"}\n`, { flag: "a" });
    });
  }
  await import(join(REPOSITORY, "packages/compiler/src/cli.ts"));
}

/** A check before the first change says nothing about the agent's work. */
function hashOf(root: string): string {
  const hash = createHash("sha256");
  const files = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((path) => /^(ananke|src)[\\/.].*\.(ananke|ts|yaml)$/.test(path))
    .sort();
  for (const file of files) hash.update(`${file}\n`).update(readFileSync(join(root, file)));
  return hash.digest("hex");
}

function firstCheck(log: string): boolean | null {
  if (!existsSync(log)) return null;
  return readFileSync(log, "utf8").startsWith("passed");
}

export type Summary = {
  tasks: number;
  passedShare: number;
  firstCheckShare: number;
  /** Of the tasks that passed. */
  averageRounds: number;
  averageTokens: number;
};

export function summarize(outcomes: readonly Outcome[]): Summary {
  const passed = outcomes.filter((outcome) => outcome.passed);
  const average = (values: readonly number[]) =>
    values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
  const share = (test: (outcome: Outcome) => boolean) =>
    average(outcomes.map((outcome) => (test(outcome) ? 1 : 0)));
  return {
    tasks: outcomes.length,
    passedShare: share((outcome) => outcome.passed),
    firstCheckShare: share((outcome) => outcome.firstCheckPassed === true),
    averageRounds: average(passed.map(({ rounds }) => rounds)),
    averageTokens: Math.round(average(outcomes.map(({ tokens }) => tokens))),
  };
}
