// Runs the evaluation with Claude Code: node evals/run.ts --model <model> [--task <id>]...
// This starts an agent for every task and costs tokens, so `pnpm verify` does not do it.
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { describePackage, WORKSPACE } from "../packages/compiler/src/scaffold/init.ts";
import { type Agent, evaluate, type Outcome, summarize } from "./evaluate.ts";
import { run } from "./grade.ts";
import { createStart, REPOSITORY, TASKS, type Task } from "./tasks.ts";

const { values } = parseArgs({
  options: {
    model: { type: "string" },
    task: { type: "string", multiple: true },
    /** Stops a round that costs more, in US dollars. */
    budget: { type: "string", default: "3" },
  },
});
const { model } = values;
if (model === undefined) throw new Error("Give the model, for example --model sonnet");
const unknown = values.task?.filter((id) => !TASKS.some((task) => task.id === id)) ?? [];
if (unknown.length > 0) throw new Error(`Unknown task: ${unknown.join(", ")}`);

/** What the agent may do without asking. Everything else is refused, because nobody can answer. */
const ALLOWED = [
  "Read(./**)",
  "Edit(./**)",
  "Write(./**)",
  "Glob(./**)",
  "Grep(./**)",
  ...["pnpm exec anankec", "pnpm verify", "pnpm exec tsc", "pnpm exec vitest run", "ls"].map(
    (command) => `Bash(${command}:*)`,
  ),
];

/** Claude Code without the user's own settings, memory, plugins and connectors. */
function claude(): Agent {
  let session = "";
  return async (root, message, round) => {
    const output = await start(
      root,
      [
        "--print",
        "--output-format",
        "json",
        "--model",
        model ?? "",
        "--safe-mode",
        "--strict-mcp-config",
        "--tools",
        "Bash,Read,Edit,Write,Glob,Grep",
        "--allowedTools",
        ALLOWED.join(","),
        "--permission-prompts",
        "none",
        "--max-budget-usd",
        values.budget,
        ...(round === 1 ? [] : ["--resume", session]),
      ],
      message,
    );
    const result: {
      session_id: string;
      total_cost_usd?: number;
      usage?: Record<string, unknown>;
    } = JSON.parse(output);
    const usage = result.usage ?? {};
    session = result.session_id;
    const tokens = [
      "input_tokens",
      "cache_creation_input_tokens",
      "cache_read_input_tokens",
      "output_tokens",
    ].reduce((sum, key) => sum + Number(usage[key] ?? 0), 0);
    return { tokens, costUsd: result.total_cost_usd ?? 0 };
  };
}

/** The message goes to stdin, where its length and characters do not matter. */
function start(cwd: string, args: string[], message: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("claude", args, { cwd, stdio: ["pipe", "pipe", "inherit"] });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    child.on("error", reject);
    // A round that ran out of budget has a status other than 0, and still a result.
    child.on("close", (status) =>
      output === "" ? reject(new Error(`claude exited with ${status}`)) : resolve(output),
    );
    child.stdin.end(message);
  });
}

/** Outside the repository, so that its CLAUDE.md and docs are out of reach. */
async function runTask(task: Task): Promise<Outcome> {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "ananke-eval-")));
  const root = join(directory, "project");
  try {
    createStart(task, root);
    const { packageFile } = describePackage(readFileSync(join(root, "package.json"), "utf8"), root);
    writeFileSync(join(root, "package.json"), packageFile);
    if (!existsSync(join(root, "pnpm-workspace.yaml"))) {
      writeFileSync(join(root, "pnpm-workspace.yaml"), WORKSPACE);
    }
    const install = run(root, "pnpm", "install", "--prefer-offline");
    if (!install.passed) throw new Error(`pnpm install failed:\n${install.output}`);
    return await evaluate(task, root, join(directory, "checks.log"), claude());
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const outcomes: Outcome[] = [];
for (const task of TASKS) {
  if (values.task !== undefined && !values.task.includes(task.id)) continue;
  const outcome = await runTask(task);
  outcomes.push(outcome);
  console.log(
    `${outcome.passed ? "passed" : "FAILED"} ${task.id}: ${outcome.rounds} round(s), ${outcome.tokens} tokens, $${outcome.costUsd.toFixed(2)}, ${outcome.seconds} s`,
  );
}
const summary = summarize(outcomes);
const date = new Date().toISOString().slice(0, 10);
const results = join(REPOSITORY, "evals/results");
mkdirSync(results, { recursive: true });
const file = join(results, `${date}-${model.replace(/[^a-z0-9.-]+/gi, "-")}.json`);
writeFileSync(file, `${JSON.stringify({ date, model, summary, outcomes }, null, 2)}\n`);
console.log(summary, `\nWritten to ${file}`);
