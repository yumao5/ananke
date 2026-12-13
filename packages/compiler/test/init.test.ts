// `anankec init`, and that the project it creates passes its own `pnpm verify`.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { z } from "zod";
import { anankec, createDirectory, run } from "./support/projects.ts";

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
const PackageFile = z.object({
  name: z.string(),
  scripts: z.record(z.string(), z.string()).default({}),
  dependencies: z.record(z.string(), z.string()).default({}),
  devDependencies: z.record(z.string(), z.string()).default({}),
});
const readPackage = (file: string) => PackageFile.parse(JSON.parse(readFileSync(file, "utf8")));

let directory = "";
beforeAll(() => {
  directory = createDirectory("init");
});
afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

const init = (cwd: string, ...args: string[]) => anankec(cwd, "init", ...args);

describe("a new project", () => {
  let root = "";
  beforeAll(() => {
    expect(init(directory, "My App")).toMatchObject({
      status: 0,
      stdout: expect.stringContaining("  cd My App\n  pnpm install\n"),
    });
    root = join(directory, "My App");
  });

  test("passes its own verify script as it is", () => {
    const { verify = "" } = readPackage(join(root, "package.json")).scripts;
    expect(verify).toBe("anankec check && tsc && vitest run");
    const { status, stdout, stderr } = run(root, "sh", "-c", verify);
    expect({ status, output: status === 0 ? "" : stdout + stderr }).toEqual({
      status: 0,
      output: "",
    });
    expect(stdout).toContain("No errors in 2 files.");
    // The security tests run as well, not only those in src/.
    const tests = readdirSync(join(root, "generated/tests")).length + 2;
    expect(stdout).toMatch(new RegExp(`Test Files +${tests} passed \\(${tests}\\)`));
  }, 120_000);

  test("verify fails when a handler breaks", () => {
    const file = join(root, "src/handlers/notes/add_note.ts");
    const original = readFileSync(file, "utf8");
    writeFileSync(file, original.replace("insert({ text })", 'insert({ text: "other" })'));
    expect(run(root, "vitest", "run").status).toBe(1);
    writeFileSync(file, original.replace("db.notes", "db.users"));
    expect(run(root, "tsc").status).not.toBe(0);
    writeFileSync(file, original);
  }, 120_000);

  test("links to the packages of this repository, with the same versions as they use", () => {
    const { name, dependencies, devDependencies } = readPackage(join(root, "package.json"));
    expect(name).toBe("my-app");
    const { "@anankejs/runtime": runtime = "", ...others } = dependencies;
    const { "@anankejs/compiler": compiler = "", ...devOthers } = devDependencies;
    const target = (link: string) => resolve(realpathSync(root), link.replace(/^link:/, ""));
    expect(target(runtime)).toBe(realpathSync(path("../../runtime")));
    expect(target(compiler)).toBe(realpathSync(path("..")));
    const own = readPackage(path("../package.json"));
    const repository = readPackage(path("../../../package.json"));
    const versions = {
      ...repository.devDependencies,
      ...own.dependencies,
      ...own.devDependencies,
    };
    for (const [dependency, version] of Object.entries({ ...others, ...devOthers })) {
      expect(`${dependency} ${version}`).toBe(`${dependency} ${versions[dependency]}`);
    }
  });

  test("tells coding agents to read the manual", () => {
    for (const file of ["AGENTS.md", "CLAUDE.md", ".claude/skills/ananke/SKILL.md"]) {
      expect(readFileSync(join(root, file), "utf8")).toContain("`pnpm exec anankec docs --agent`");
    }
    const skill = readFileSync(join(root, ".claude/skills/ananke/SKILL.md"), "utf8");
    expect(skill).toMatch(/^---\nname: ananke\ndescription: .{50,}\n---\n/);
  });

  test("is not overwritten by a second init", () => {
    const file = join(root, "src/handlers/notes/add_note.ts");
    const before = readFileSync(file, "utf8");
    const { status, stdout, stderr } = init(root);
    expect([status, stdout]).toEqual([2, ""]);
    expect(stderr).toContain("already has");
    expect(readFileSync(file, "utf8")).toBe(before);
  });
});

test("init in a directory with other files keeps them", () => {
  const root = join(directory, "existing");
  mkdirSync(join(root, ".git"), { recursive: true });
  writeFileSync(join(root, "README.md"), "mine");
  writeFileSync(join(root, ".gitignore"), "mine too");
  writeFileSync(join(root, "CLAUDE.md"), "mine as well");
  const { status, stdout } = init(root);
  expect(status).toBe(0);
  expect(stdout).not.toContain("cd ");
  expect(readFileSync(join(root, "README.md"), "utf8")).toBe("mine");
  expect(readFileSync(join(root, ".gitignore"), "utf8")).toBe("mine too");
  expect(readFileSync(join(root, "CLAUDE.md"), "utf8")).toBe("mine as well");
  expect(existsSync(join(root, "ananke.lock"))).toBe(true);
});

test("init writes nothing when one of its files is there", () => {
  const root = join(directory, "taken");
  mkdirSync(join(root, "ananke"), { recursive: true });
  expect(init(root)).toMatchObject({
    status: 2,
    stderr: expect.stringContaining("already has ananke"),
  });
  expect(readdirSync(root)).toEqual(["ananke"]);
});
