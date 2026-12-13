import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parseModules } from "../src/modules.ts";
import { analyzeProject } from "../src/project.ts";

const reference = readFileSync(new URL("../../../docs/errors.md", import.meta.url), "utf8");

const CONTRACTS = [
  "roles { Owner }",
  "entity Customer tenant_scoped { name: String }",
  "entity Invoice tenant_scoped { customer: Id<Customer> }",
  "event Paid { invoice: Id<Invoice> }",
].join("\n");
const MODULES = `modules:
  customers:
    owns: [Customer]
  billing:
    owns: [Invoice]
    consumes: [Customer]
    publishes: [Paid]
  mail:
    subscribes: [Paid]
`;
const POLICY = "policy p = user.role == Owner\n";

/** Checks a project; `files` are added to the contracts above or replace them. */
function diagnose(modules: string | null, files: Record<string, string> = {}) {
  const all = {
    "ananke/contracts/a.ananke": CONTRACTS,
    "ananke/contracts/p.ananke": POLICY,
    ...files,
  };
  const sources = Object.entries(all).map(([file, text]) => ({
    file,
    bytes: new TextEncoder().encode(text),
  }));
  return analyzeProject({ sources, modules }).diagnostics;
}
const short = (...args: Parameters<typeof diagnose>) =>
  diagnose(...args).map(({ code, file, line, col }) => `${code} ${file}:${line}:${col}`);

describe("the modules file", () => {
  test("is read with comments, spaces, empty lists and Windows line endings", () => {
    const text =
      "# c\r\nmodules:\r\n\r\n  a-b: # c\r\n    owns: [ A,B ,C ]\r\n    consumes: []\r\n";
    const { modules, problems } = parseModules(text);
    expect(problems).toEqual([]);
    expect(modules).toHaveLength(1);
    expect(modules[0]).toMatchObject({
      name: { text: "a-b", pos: { line: 4, col: 3 } },
      owns: [
        { text: "A", pos: { line: 5, col: 13 } },
        { text: "B", pos: { line: 5, col: 15 } },
        { text: "C", pos: { line: 5, col: 18 } },
      ],
      consumes: [],
    });
  });

  test.each([
    ["billing:\n  owns: [Invoice]", 1],
    ["modules:\n billing:", 2],
    ["modules:\n    owns: [Invoice]", 2],
    ["modules:\n  billing:\n    own: [Invoice]", 3],
    ["modules:\n  billing:\n    owns: Invoice", 3],
    ["modules:\n  billing:\n    owns:\n      - Invoice", 3],
    ["modules:\n  billing:\n    owns: [Invoice Plan]", 3],
    ["modules:\n  billing:\n    owns: [Invoice,]", 3],
    ["modules:\n  billing:\n    owns: [Invoice]\n    owns: [Plan]", 4],
    ["modules:\n  Billing:", 2],
    ["modules:\n\tbilling:", 2],
  ])("L001 for %j", (text, line) => {
    const [first] = diagnose(text);
    expect(first).toMatchObject({ code: "L001", file: "ananke.modules.yaml", line });
    expect(first?.fix).not.toBe("");
  });

  test("an unreadable line is the only error, not also what it was meant to say", () => {
    expect(short(MODULES.replace("owns: [Invoice]", "owns: Invoice"))).toEqual([
      "L001 ananke.modules.yaml:5:5",
    ]);
  });

  test("names that repeat or do not exist", () => {
    expect(short(`${MODULES}  mail:\n`)).toEqual(["L003 ananke.modules.yaml:10:3"]);
    expect(short(MODULES.replace("[Paid]", "[Paid, Paid]"))).toEqual([
      "L003 ananke.modules.yaml:7:23",
    ]);
    expect(short(`${MODULES}  contracts:\n`)).toEqual(["L003 ananke.modules.yaml:10:3"]);
    const [entity] = diagnose(MODULES.replace("consumes: [Customer]", "consumes: [Custmer]"));
    expect(entity).toMatchObject({ code: "L002", fix: "Replace `Custmer` with `Customer`" });
    const [event] = diagnose(MODULES.replace("subscribes: [Paid]", "subscribes: [Payd]"));
    expect(event).toMatchObject({ code: "L030", fix: "Replace `Payd` with `Paid`" });
  });

  test("is not needed without entities", () => {
    expect(short(null, { "ananke/contracts/a.ananke": "roles { Owner }" })).toEqual([]);
  });
});

describe("L062 ownership", () => {
  test("every entity has exactly one owner", () => {
    expect(short(MODULES)).toEqual([]);
    expect(short(MODULES.replace("owns: [Invoice]", "owns: []"))).toEqual([
      "L062 ananke/contracts/a.ananke:3:8",
    ]);
    expect(short(MODULES.replace("owns: [Invoice]", "owns: [Invoice, Customer]"))).toEqual([
      "L062 ananke.modules.yaml:5:21",
    ]);
  });

  test("without a file, the fix is a complete one", () => {
    const files = {
      "ananke/billing/a.ananke": "endpoint e GET /a policy p output Invoice uses db",
    };
    const diagnostics = diagnose(null, files);
    expect(diagnostics).toMatchObject([{ code: "L062", file: "ananke/contracts/a.ananke" }]);
    const fix = diagnostics[0]?.fix ?? "";
    expect(diagnose(fix.slice(fix.indexOf("modules:")), files)).toEqual([]);
  });

  test("a module can own User, but not Tenant", () => {
    expect(short(`${MODULES}    owns: [User]\n`)).toEqual([]);
    expect(short(`${MODULES}    owns: [Tenant]\n`)).toEqual(["L062 ananke.modules.yaml:10:12"]);
  });
});

describe("L060 entities of other modules", () => {
  const inMail = (clauses: string, modules = MODULES) =>
    diagnose(modules, { "ananke/mail/a.ananke": `endpoint e POST /a\n  policy p\n  ${clauses}` });

  test.each([
    "output Invoice",
    "output Option<Invoice>",
    "output List<Id<Invoice>>",
    "input { a: Int, b: Option<Id<Invoice>> }\n  output Json",
  ])("%s", (clauses) => {
    expect(inMail(clauses)).toMatchObject([
      {
        code: "L060",
        file: "ananke/mail/a.ananke",
        symbol: "e",
        fix: expect.stringContaining("consumes: [Invoice]"),
      },
    ]);
  });

  test("is reported once per entity and not for built-in or consumed ones", () => {
    const clauses = "input { a: Id<Invoice>, b: Id<Customer> }\n  output List<Invoice>";
    expect(inMail(clauses).map(({ message }) => message)).toEqual([
      "The module `mail` neither owns nor consumes `Invoice`",
      "The module `mail` neither owns nor consumes `Customer`",
    ]);
    expect(inMail(clauses, `${MODULES}    consumes: [Invoice, Customer]\n`)).toEqual([]);
    expect(inMail("input { a: Id<User> }\n  output Tenant")).toEqual([]);
    expect(inMail("input { a: Money, b: A | B }\n  output List<String>")).toEqual([]);
  });

  test("the fix of a module that is not in the file adds the module", () => {
    const files = { "ananke/other/a.ananke": "endpoint e GET /a policy p output Invoice" };
    const [first] = diagnose(MODULES, files);
    expect(first).toMatchObject({ code: "L060", file: "ananke/other/a.ananke" });
    const lines = first?.fix.split("\n").slice(1).join("\n");
    expect(diagnose(`${MODULES}${lines}\n`, files)).toEqual([]);
  });
});

test("L061 for events that the module does not publish or subscribe to", () => {
  const files = {
    "ananke/mail/a.ananke": "endpoint e POST /a policy p output Json emits Paid",
    "ananke/billing/a.ananke": "listener l on Paid",
  };
  expect(diagnose(MODULES, files)).toMatchObject([
    {
      code: "L061",
      file: "ananke/billing/a.ananke",
      fix: expect.stringContaining("subscribes: [Paid]"),
    },
    {
      code: "L061",
      file: "ananke/mail/a.ananke",
      fix: expect.stringContaining("publishes: [Paid]"),
    },
  ]);
  const allowed = MODULES.replace("publishes: [Paid]", "publishes: [Paid]\n    subscribes: [Paid]");
  expect(diagnose(`${allowed}    publishes: [Paid]\n`, files)).toEqual([]);
});

test("L063 for declarations in the wrong directory", () => {
  const modules = "modules:\n  a:\n    owns: [X]\n    subscribes: [E]\n";
  expect(
    diagnose(modules, {
      "ananke/contracts/a.ananke": "endpoint in_contracts GET /a policy p output Json",
      "ananke/a/a.ananke": "roles { Owner }\nentity X global { a: Int }\nevent E {}",
      "ananke/a/nested/ok.ananke":
        "endpoint ok GET /ok policy p output Json\npolicy q = user.role == Owner",
      "ananke/root.ananke": "listener in_root on E",
    }).map(({ code, symbol }) => `${code} ${symbol}`),
  ).toEqual(["L063 roles", "L063 X", "L063 E", "L063 in_contracts", "L063 in_root"]);
});

describe("docs/errors.md", () => {
  /** The projects of the failing and the fixed example; the first line of a block is its path. */
  const examples = (code: string) => {
    const section = reference.split(/^## /m).find((part) => part.startsWith(`${code}: `)) ?? "";
    return section.split("\nFixed:\n").map((half) => {
      const blocks = [...half.matchAll(/```(?:yaml|ananke)\n(?:#|\/\/) (\S+)\n([\s\S]*?)```/g)];
      return new Map(blocks.map(([, path = "", text = ""]) => [path, text] as const));
    });
  };
  const codes = (project: Map<string, string>) => {
    const sources = [...project]
      .filter(([file]) => file.endsWith(".ananke"))
      .map(([file, text]) => ({ file, bytes: new TextEncoder().encode(text) }));
    const modules = project.get("ananke.modules.yaml") ?? null;
    return analyzeProject({ sources, modules }).diagnostics.map(({ code }) => code);
  };

  test.each(["L060", "L061", "L062", "L063"])("the examples of %s", (code) => {
    const [failing, fixed] = examples(code);
    expect(failing?.size).toBeGreaterThan(1);
    expect(fixed?.size).toBeGreaterThan(1);
    expect(codes(failing ?? new Map())).toEqual([code]);
    expect(codes(fixed ?? new Map())).toEqual([]);
  });
});
