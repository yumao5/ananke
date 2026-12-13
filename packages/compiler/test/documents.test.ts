// The examples in ANANKE.md and in the recipes are complete projects. These tests run them.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { readManual, recipeNames } from "../src/docs.ts";
import { errorCodes } from "../src/explain.ts";
import { COMPILER_VERSION } from "../src/index.ts";
import {
  anankec,
  createDirectory,
  filesIn,
  mustRun,
  run,
  runTests,
  write,
} from "./support/projects.ts";

const recipes = recipeNames();
let directory = "";

beforeAll(() => {
  directory = createDirectory("documents");
});
afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

/** A new project with the files of a document on top. */
function createFrom(document: string, name: string, isComplete: boolean): string {
  const root = join(directory, name);
  mustRun(directory, "anankec", "init", name);
  if (isComplete) {
    for (const path of ["ananke", "src/handlers", "generated", "ananke.lock"]) {
      rmSync(join(root, path), { recursive: true });
    }
  }
  const files = filesIn(document);
  expect(files.size).toBeGreaterThan(2);
  for (const [file, text] of files) write(root, file, text);
  mustRun(root, "anankec", "build");
  mustRun(root, "anankec", "contract", "accept");
  expect(anankec(root, "check")).toMatchObject({
    status: 0,
    stdout: expect.stringMatching(/^No err/),
  });
  // Every handler and test is in the document; the build added no stubs.
  for (const file of files.keys()) expect(existsSync(join(root, file))).toBe(true);
  expect(run(root, "tsc")).toMatchObject({ status: 0, stdout: "" });
  return root;
}

describe("the recipes", () => {
  test.each(recipes)(
    "%s passes anankec check and tsc",
    (name) => {
      createFrom(`docs/recipes/${name}.md`, name, false);
    },
    120_000,
  );

  test("pass their tests, and the security tests of their endpoints", () => {
    write(
      directory,
      "vitest.config.ts",
      readFileSync(join(directory, "crud/vitest.config.ts"), "utf8")
        .replace("src/**", "*/src/**")
        .replace("generated/tests", "*/generated/tests"),
    );
    const { status, stdout, stderr } = runTests(directory);
    expect(status === 0 ? "" : stdout + stderr).toBe("");
    // At least the two tests of `anankec init` in each.
    const [, count = "0"] = /Test Files +(\d+) passed/.exec(stdout) ?? [];
    expect(Number(count)).toBeGreaterThan(recipes.length * 5);
  }, 300_000);

  test("cover the tasks that the plan lists", () => {
    expect(recipes).toEqual([
      "clock",
      "crud",
      "custom-error",
      "events",
      "http-call",
      "new-module",
      "pagination",
      "public-endpoint",
      "read-other-module",
      "transaction",
    ]);
  });

  test("the commands of new-module give the files that it shows", () => {
    const files = filesIn("docs/recipes/new-module.md");
    const text = readFileSync(
      new URL("../../../docs/recipes/new-module.md", import.meta.url),
      "utf8",
    );
    const commands = /```sh\n([\s\S]*?)```/.exec(text)?.[1] ?? "";
    const root = join(directory, "commands");
    mustRun(directory, "anankec", "init", "commands");
    const cli = `node ${JSON.stringify(new URL("../src/cli.ts", import.meta.url).pathname)}`;
    mustRun(root, "sh", "-ec", commands.replace(/^anankec/gm, cli));
    for (const [file, content] of files) {
      if (file.startsWith("src/")) expect(existsSync(join(root, file))).toBe(true);
      else expect(readFileSync(join(root, file), "utf8")).toBe(content);
    }
    expect(anankec(root, "check").status).toBe(0);
  }, 120_000);
});

describe("ANANKE.md", () => {
  const manual = readManual();

  test("its example passes everything", () => {
    const root = createFrom("ANANKE.md", "manual", true);
    const { status, stdout, stderr } = runTests(root);
    expect(status === 0 ? "" : stdout + stderr).toBe("");
  }, 300_000);

  test("has 3,000 to 5,000 tokens", () => {
    // There is no tokenizer here. English and code have 3 to 4 characters per token.
    expect(manual.length / 4).toBeGreaterThan(3000);
    expect(manual.length / 3).toBeLessThan(5000);
  });

  test("is for this version, and mentions every error code and command", () => {
    expect(manual).toContain(`For anankec ${COMPILER_VERSION}.`);
    const reference = readFileSync(new URL("../../../docs/errors.md", import.meta.url), "utf8");
    const rows = [...manual.matchAll(/^\| (L\d{3}(?:[–,] ?L?\d*)*) +\|/gm)].map((m) => m[1] ?? "");
    const mentioned = rows.flatMap((row) => {
      const [first = 0, last = first] = [...row.matchAll(/\d+/g)].map(Number);
      return Array.from({ length: last - first + 1 }, (_, i) => first + i);
    });
    const expected = errorCodes(reference).map((code) => Number(code.slice(1)));
    expect(expected.filter((code) => !mentioned.includes(code))).toEqual([]);
    expect(
      mentioned.filter((code) => !expected.includes(code)),
      "codes that do not exist",
    ).toEqual([]);
    for (const command of [
      "check",
      "build",
      "add",
      "describe",
      "explain",
      "docs",
      "contract accept",
    ]) {
      expect(manual).toContain(`anankec ${command}`);
    }
  });
});
