// `anankec add`: what it creates must pass `anankec check` as it is.
import { cpSync, existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { addModule, addToModule, parseModules } from "../src/modules.ts";
import { anankec, createDirectory, mustRun, run, write } from "./support/projects.ts";

let directory = "";
let root = "";
let n = 0;
beforeAll(() => {
  directory = createDirectory("add");
  mustRun(directory, "anankec", "init", "template");
});
afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});
beforeEach(() => {
  n += 1;
  root = join(directory, `project${n}`);
  cpSync(join(directory, "template"), root, { recursive: true });
});

const read = (file: string) => readFileSync(join(root, file), "utf8");
const add = (...args: string[]) => anankec(root, "add", ...args);
const codes = () => {
  const diagnostics: { code: string }[] = JSON.parse(anankec(root, "check", "--json").stdout);
  return diagnostics.map(({ code }) => code);
};
/** Every file, to see that nothing changed. */
const everything = () =>
  new Map(
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .map((path) => [path, readFileSync(path, "utf8")]),
  );

describe("each command leaves a project that passes anankec check", () => {
  test("module, entity, endpoint and listener, one after the other", () => {
    const commands = [
      ["module", "tasks"],
      [
        "entity",
        "Task",
        "title: String",
        "note: Id<Note>",
        "done: Bool @default(false)",
        "--module",
        "tasks",
      ],
      [
        "endpoint",
        "add_task",
        "POST",
        "/tasks",
        "--module",
        "tasks",
        "--policy",
        "is_member",
        "--input",
        "title: String, note: Id<Note>",
        "--output",
        "Task",
        "--errors",
        "NotFound | Full",
        "--uses",
        "db, clock",
      ],
      ["endpoint", "ping", "GET", "/ping", "--module", "tasks", "--public", "--output", "Bool"],
    ];
    for (const command of commands) {
      expect(add(...command)).toMatchObject({ status: 0, stderr: "" });
      expect([command[1], codes()]).toEqual([command[1], []]);
    }
    write(root, "ananke/contracts/events.ananke", "event TaskAdded { task: Id<Task> }\n");
    mustRun(root, "anankec", "build");
    mustRun(root, "anankec", "contract", "accept");
    expect(
      add("listener", "on_task", "--on", "TaskAdded", "--module", "tasks", "--uses", "email")
        .status,
    ).toBe(0);
    expect(codes()).toEqual([]);

    // Types and tests as well, except the new business tests: those wait for the handlers.
    expect(run(root, "tsc")).toMatchObject({ status: 0, stdout: "" });
    const { status, stdout, stderr } = run(root, "vitest", "run");
    expect(status).toBe(1);
    const failed = [...`${stdout}${stderr}`.matchAll(/FAIL +(\S+)/g)].map(([, file]) => file);
    expect([...new Set(failed)].sort()).toEqual([
      "src/handlers/tasks/add_task.test.ts",
      "src/handlers/tasks/on_task.test.ts",
      "src/handlers/tasks/ping.test.ts",
    ]);

    // And they pass with a handler.
    write(
      root,
      "src/handlers/tasks/ping.ts",
      `import { ok } from "@anankejs/runtime";
import type { PingHandler } from "../../../generated/context.ts";

const handler: PingHandler = async () => ok(true);

export default handler;
`,
    );
    expect(run(root, "vitest", "run", "src/handlers/tasks/ping.test.ts").status).toBe(0);
  }, 120_000);

  test("a global entity, and a module in a project that has none", () => {
    rmSync(join(root, "ananke"), { recursive: true });
    rmSync(join(root, "src/handlers"), { recursive: true });
    rmSync(join(root, "ananke.modules.yaml"));
    rmSync(join(root, "ananke.lock"));
    write(root, "ananke/contracts/roles.ananke", "roles { Owner }\n");
    mustRun(root, "anankec", "contract", "accept");
    expect(add("module", "plans").status).toBe(0);
    expect(
      add("entity", "Plan", "code: String @unique", "--module", "plans", "--global").status,
    ).toBe(0);
    expect(read("ananke/contracts/roles.ananke")).toBe(
      "roles { Owner }\n\nentity Plan global {\n  code: String @unique\n}\n",
    );
    expect(codes()).toEqual([]);
  });
});

describe("the module gets the access that the declaration needs", () => {
  test("consumes, publishes and subscribes, each once", () => {
    write(
      root,
      "ananke/contracts/more.ananke",
      "entity Tag tenant_scoped { name: String }\nevent Tagged {}\n",
    );
    write(
      root,
      "ananke.modules.yaml",
      "modules:\n  notes:\n    owns: [Note]\n  tags: # all of them\n    owns: [Tag]\n",
    );
    mustRun(root, "anankec", "build");
    mustRun(root, "anankec", "contract", "accept");
    const input = "note: Id<Note>, tag: Id<Tag>, by: Id<User>";
    const { stdout } = add(
      "endpoint",
      "tag_note",
      "POST",
      "/tags",
      "--module",
      "tags",
      "--policy",
      "is_member",
      "--input",
      input,
      "--output",
      "List<Note>",
      "--emits",
      "Tagged",
    );
    expect(stdout).toContain("ananke.modules.yaml: tags now consumes Note\n");
    expect(stdout).toContain("ananke.modules.yaml: tags now publishes Tagged\n");
    add("listener", "on_tagged", "--on", "Tagged", "--module", "notes");
    expect(read("ananke.modules.yaml")).toBe(
      "modules:\n  notes:\n    owns: [Note]\n    subscribes: [Tagged]\n  tags: # all of them\n    owns: [Tag]\n    consumes: [Note]\n    publishes: [Tagged]\n",
    );
    expect(codes()).toEqual([]);
  });
});

test("the access follows from the output alone, and the test signs in with a role that may call", () => {
  mustRun(root, "anankec", "add", "module", "stats");
  write(root, "ananke/stats/policy.ananke", "policy is_plain = user.role == Member\n");
  const { status, stdout } = add(
    ...["endpoint", "all_notes", "GET", "/stats", "--module", "stats"],
    ...["--policy", "is_plain", "--output", "List<Note>", "--uses", "db"],
  );
  expect([status, stdout]).toEqual([0, expect.stringContaining("stats now consumes Note\n")]);
  expect(stdout).not.toContain("ananke.lock");
  expect(read("src/handlers/stats/all_notes.test.ts")).toContain(
    'app.call("all_notes", tenant.users.Member, {})',
  );
});

describe("ananke.lock", () => {
  test("an endpoint does not change it, an entity does", () => {
    const before = read("ananke.lock");
    add("endpoint", "ping", "GET", "/ping", "--module", "notes", "--public", "--output", "Bool");
    expect(read("ananke.lock")).toBe(before);
    expect(add("entity", "Tag", "name: String", "--module", "notes").stdout).toContain(
      "a person must review",
    );
    expect(read("ananke.lock")).not.toBe(before);
  });

  test("a contract that someone else changed is not accepted with it", () => {
    const before = read("ananke.lock");
    write(root, "ananke/contracts/more.ananke", "event Other {}\n");
    const { status, stdout } = add("entity", "Tag", "name: String", "--module", "notes");
    expect(status).toBe(0);
    expect(stdout).toContain("run `anankec contract accept`");
    expect(read("ananke.lock")).toBe(before);
    expect(codes()).toContain("L050");
  });
});

describe("a declaration with an error changes nothing", () => {
  const endpoint = (...options: string[]) => [
    "endpoint",
    "get_note",
    "GET",
    "/notes/:id",
    "--module",
    "notes",
    ...options,
  ];
  test.each([
    ["L001", ["entity", "Tag", "name String", "--module", "notes"]],
    ["L002", ["entity", "Tag", "name: Strin", "--module", "notes"]],
    ["L003", ["entity", "Note", "name: String", "--module", "notes"]],
    ["L021", endpoint("--policy", "is_membr", "--input", "id: Id<Note>", "--output", "Note")],
    ["L022", endpoint("--policy", "is_member", "--output", "Note")],
    ["L026", endpoint("--public", "--input", "id: Id<Note>", "--output", "Note")],
    ["L030", ["listener", "l", "--on", "Nothing", "--module", "notes"]],
  ])("%s", (code, args) => {
    const before = everything();
    const { status, stdout } = add(...args);
    expect(status).toBe(1);
    expect(stdout).toContain(`error ${code}`);
    expect(stdout).toContain("Nothing was added. The declaration was:");
    expect(everything()).toEqual(before);
  });

  test("also when the project had errors before", () => {
    write(root, "ananke/notes/broken.ananke", "endpoint\n");
    const before = everything();
    const { status, stdout } = add("module", "tasks");
    expect([status, stdout]).toEqual([1, expect.stringContaining("Fix these first")]);
    expect(everything()).toEqual(before);
  });
});

test.each([
  [[], "one of entity, endpoint, listener, module"],
  [["policy", "p"], "one of entity, endpoint, listener, module"],
  [["entity"], "expected a name"],
  [["entity", "Tag", "--module", "notes"], "at least one field"],
  [["entity", "Tag", "name: String"], "expected --module"],
  [
    ["entity", "Tag", "name: String", "--module", "nots"],
    "The modules are notes. Run `anankec add module nots`",
  ],
  [["entity", "Tag", "name: String", "--module", "notes", "--public"], "has no option --public"],
  [["endpoint", "e", "--module", "notes"], "expected a method and a path"],
  [
    ["endpoint", "e", "GET", "/e", "--module", "notes", "--output", "Bool"],
    "either --policy <name> or --public",
  ],
  [
    [
      "endpoint",
      "e",
      "GET",
      "/e",
      "--module",
      "notes",
      "--output",
      "Bool",
      "--public",
      "--policy",
      "p",
    ],
    "either --policy",
  ],
  [["endpoint", "e", "GET", "/e", "--module", "notes", "--public"], "expected --output"],
  [["listener", "l", "--module", "notes"], "expected --on"],
  [["module", "notes"], "already exists"],
  [["module", "contracts"], "in lower case"],
  [["module", "Tasks"], "in lower case"],
])("anankec add %j exits with 2", (args, message) => {
  const before = everything();
  const { status, stderr } = add(...args);
  expect(status).toBe(2);
  expect(stderr).toContain(message);
  expect(everything()).toEqual(before);
});

describe("editing ananke.modules.yaml", () => {
  const text =
    "# top\nmodules:\n  a: # first\n    owns: [X, Y] # two\n\n  b:\n    subscribes: []\n";
  test.each([
    ["a", "owns", "    owns: [X, Y, Z] # two\n"],
    ["a", "consumes", "    owns: [X, Y] # two\n    consumes: [Z]\n"],
    ["a", "subscribes", "    owns: [X, Y] # two\n    subscribes: [Z]\n"],
    ["b", "subscribes", "    subscribes: [Z]\n"],
    ["b", "owns", "  b:\n    owns: [Z]\n    subscribes: []\n"],
  ] as const)("adds to %s %s and keeps the rest", (module, key, expected) => {
    const result = addToModule(text, module, key, "Z");
    expect(result).toContain(expected);
    expect(result).toContain("# top\nmodules:\n  a: # first\n");
    const { modules, problems } = parseModules(result);
    expect(problems).toEqual([]);
    expect(modules.find(({ name }) => name.text === module)?.[key].at(-1)?.text).toBe("Z");
    const count = (source: string) =>
      parseModules(source).modules.flatMap((m) => [...m.owns, ...m.consumes, ...m.subscribes])
        .length;
    expect(count(result)).toBe(count(text) + 1);
  });

  test("a new module goes to the end", () => {
    expect(addModule(text, "c")).toBe(`${text}  c:\n`);
    expect(addModule(null, "c")).toBe("modules:\n  c:\n");
  });
});

test("an existing handler is kept", () => {
  write(root, "src/handlers/notes/ping.ts", "mine");
  add("endpoint", "ping", "GET", "/ping", "--module", "notes", "--public", "--output", "Bool");
  expect(read("src/handlers/notes/ping.ts")).toBe("mine");
  expect(existsSync(join(root, "src/handlers/notes/ping.test.ts"))).toBe(true);
});
