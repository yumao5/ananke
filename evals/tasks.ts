// The tasks of the evaluation. Each is a directory in tasks/: PROMPT.md is what the agent reads,
// start/ what differs from examples/invoicing at the beginning, grade.test.ts the hidden tests, and
// solution/ one right answer, which shows that the task can be solved and the grader works.
import { cpSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export type Task = {
  id: string;
  /** What the plan calls it. */
  title: string;
  /** Whether the task needs a change in ananke/contracts/. Any other change there fails it. */
  changesContracts: boolean;
};

export const TASKS: readonly Task[] = [
  { id: "add-endpoint", title: "Add an endpoint", changesContracts: false },
  { id: "transaction", title: "Add a transactional operation", changesContracts: false },
  { id: "event-listener", title: "Add an event listener", changesContracts: false },
  { id: "public-endpoint", title: "Add a public endpoint", changesContracts: true },
  { id: "new-module", title: "Create a module", changesContracts: true },
  { id: "fix-error", title: "Fix a given error", changesContracts: false },
  { id: "cross-module-read", title: "Read-only cross-module reference", changesContracts: false },
  { id: "add-authorization", title: "Change who may call an endpoint", changesContracts: false },
];

export const REPOSITORY = fileURLToPath(new URL("..", import.meta.url));
const EXAMPLE = join(REPOSITORY, "examples/invoicing");

export const pathOf = (task: Task, file: string) => join(REPOSITORY, "evals/tasks", task.id, file);
export const promptOf = (task: Task) => readFileSync(pathOf(task, "PROMPT.md"), "utf8");

/** Copies the project that the agent starts with. */
export function createStart(task: Task, root: string): void {
  cpSync(EXAMPLE, root, {
    recursive: true,
    filter: (path) => !path.split(/[\\/]/).includes("node_modules"),
  });
  apply(task, "start", root);
}

export function apply(task: Task, part: "start" | "solution", root: string): void {
  const directory = pathOf(task, part);
  if (existsSync(directory)) cpSync(directory, root, { recursive: true });
}
