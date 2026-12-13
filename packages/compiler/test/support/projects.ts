// Real projects for tests, made by `anankec init` inside this package, so that they find its
// dependencies without an installation.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

/** An empty directory; the caller removes it. */
export function createDirectory(name: string): string {
  mkdirSync(path("../../.tmp"), { recursive: true });
  return mkdtempSync(path(`../../.tmp/${name}-`));
}

export function run(cwd: string, command: string, ...args: string[]) {
  // Not the variables of this test run, which would change the one that is started here.
  const { PATH, ...env } = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("VITEST") && name !== "TEST"),
  );
  const bins = [path("../../node_modules/.bin"), path("../../../../node_modules/.bin")];
  const { status, stdout, stderr } = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: {
      ...env,
      NODE_ENV: "test",
      NO_COLOR: "1",
      VITEST_MAX_WORKERS: "1",
      PATH: [...bins, PATH].join(":"),
    },
  });
  return { status, stdout, stderr };
}

export const anankec = (cwd: string, ...args: string[]) =>
  run(cwd, process.execPath, path("../../src/cli.ts"), ...args);

/** Runs the tests of a project that we wrote. See shared.config.ts. */
export const runTests = (cwd: string) =>
  run(cwd, "vitest", "run", "--config", path("./shared.config.ts"));

/** Runs a command that must succeed. */
export function mustRun(cwd: string, command: string, ...args: string[]): string {
  const { status, stdout, stderr } =
    command === "anankec" ? anankec(cwd, ...args) : run(cwd, command, ...args);
  if (status !== 0) throw new Error(`${command} ${args.join(" ")} failed:\n${stdout}${stderr}`);
  return stdout;
}

export function write(root: string, file: string, text: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}

/** The files in a document: code blocks whose first line is a comment with the path. */
export function filesIn(document: string): Map<string, string> {
  const text = readFileSync(path(`../../../../${document}`), "utf8");
  const blocks = text.matchAll(/^```\w+\n(?:#|\/\/) (\S+\.(?:yaml|ananke|ts))\n([\s\S]*?)^```$/gm);
  return new Map([...blocks].map(([, file = "", content = ""]) => [file, content]));
}
