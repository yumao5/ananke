import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { closest, editDistance } from "../src/checker/names.ts";
import { errorCodes } from "../src/explain.ts";
import { checkProject } from "../src/project.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const reference = read("../../../docs/errors.md");

/** Checks a project given as file contents, named a.ananke, b.ananke and so on. */
const diagnose = (...files: string[]) =>
  checkProject(
    files.map((text, i) => ({
      file: `${String.fromCharCode(97 + i)}.ananke`,
      bytes: new TextEncoder().encode(text),
    })),
  );

// On line 1 of every case below, so that the case itself is line 2.
const CONTEXT = [
  "roles { Owner Admin }",
  "policy is_admin = user.role in [Owner, Admin]",
  "entity Invoice tenant_scoped { total: Money }",
  "entity Plan global { price: Money }",
  "event Paid { invoice: Id<Invoice> }",
].join(" ");
const inContext = (source: string) => diagnose(`${CONTEXT}\n${source}`);
const field = (text: string) => `entity A tenant_scoped { ${text} }`;
const endpoint = (clauses: string, route = "GET /a") => `endpoint e ${route} ${clauses}`;

describe("docs/errors.md", () => {
  const sections = [
    ...reference.matchAll(
      /^## (L\d{3}): [\s\S]*?Fails:\n\n```ananke\n([\s\S]*?)```\n\nFixed:\n\n```ananke\n([\s\S]*?)```/gm,
    ),
  ].map(([, code = "", failing = "", fixed = ""]) => ({ code, failing, fixed }));

  test("has a section for every code up to L031", () => {
    expect(sections.map(({ code }) => code)).toEqual(
      errorCodes(reference).filter((code) => code <= "L031"),
    );
  });

  test.each(sections)("the failing example of $code reports only $code", ({ code, failing }) => {
    expect(diagnose(failing).map((diagnostic) => diagnostic.code)).toEqual([code]);
  });

  test.each(sections)("the fixed example of $code has no errors", ({ fixed }) => {
    expect(diagnose(fixed)).toEqual([]);
  });
});

describe("valid programs", () => {
  test("the full example has no errors", () => {
    expect(diagnose(read("./fixtures/full-example.ananke"))).toEqual([]);
  });

  test("declarations may be spread over files, in any order", () => {
    expect(
      diagnose(
        "endpoint e GET /plans policy p output List<Plan> emits Paid",
        "listener l on Paid uses http, clock",
        "policy p = not user.role == Owner",
        "event Paid {} entity Plan global { name: String }",
        "roles { Owner }",
      ),
    ).toEqual([]);
  });

  test.each([
    field("a: Option<Draft | Sent> @default(Sent)"),
    field(
      'a: String @default("") b: Text @default("x") c: Int @default(-1) d: Bool @default(true)',
    ),
    field("a: Decimal @default(1) b: Decimal @default(1.5)"),
    field('a: Date @default("2028-02-29") b: Timestamp @default("2026-01-31T09:00:00+02:00")'),
    field('a: Email @default("team@example.com") b: Option<Int> @index'),
    field("a: Id<User> b: Option<Id<User>> c: Id<Plan> d_id: Id<Plan>"),
    endpoint("public input { plan: Id<Plan> } output Option<Plan>"),
    endpoint("policy is_admin input { n: Int, s: String } output User", "GET /a/:n/b/:s"),
    "endpoint a GET /a public output Json endpoint b POST /a public output Json",
    // Names in different namespaces may repeat.
    "policy Invoice = user.role == Owner endpoint is_admin GET /a policy Invoice output Json",
  ])("%s", (source) => {
    expect(inContext(source)).toEqual([]);
  });
});

describe("semantic errors", () => {
  // Each source has exactly one mistake and must give exactly one error, on line 2.
  test.each([
    ["L002", field("a: string"), 29, "Replace `string` with `String`"],
    ["L002", field("a: Boolean"), 29, "Replace `Boolean` with `Bool`"],
    ["L002", field("a: Monye"), 29, "Replace `Monye` with `Money`"],
    ["L002", field("a: Invocie"), 29, "Replace `Invocie` with `Id<Invoice>`"],
    ["L002", field("a: Whatever"), 29, "Use a built-in type (`String`"],
    ["L002", field("a: Invoice"), 29, "`Id<Invoice>`"],
    ["L002", field("a: String<Int>"), 29, "Write `String`"],
    ["L002", field("a: Option"), 29, "Write `Option<String>`"],
    ["L002", field("a: Optional<Int>"), 29, "Replace `Optional` with `Option`"],
    ["L002", field("a: Id"), 29, "Write `Id<Entity>`"],
    ["L002", field("a: List<Id<Plann>>"), 37, "Replace `Id<Plann>` with `Id<Plan>`"],
    ["L002", field("a: Id<Paid>"), 32, "Use a declared entity, such as `Invoice`"],
    ["L002", field("a: Id<List<Plan>>"), 32, "Use a declared entity"],
    ["L002", field("a: Draft | String"), 37, "Use tags"],
    ["L002", field("a: Option<Option<Int>>"), 29, "Write `Option<Int>`"],
    ["L002", field("a: List<Id<Plan>>"), 29, "declare an entity that links the two"],
    [
      "L002",
      field("a: Option<List<Option<Id<User>>>>"),
      36,
      "declare an entity that links the two",
    ],
    ["L002", "event E { invoice: Invoice }", 20, "`Id<Invoice>`"],
    ["L002", endpoint("policy is_admin output Invoces"), 42, "Replace `Invoces` with `Invoice`"],
    ["L003", "entity Invoice tenant_scoped {}", 8, "Rename this entity"],
    ["L003", "event Invoice {}", 7, "Rename this event"],
    ["L003", "entity Email tenant_scoped {}", 8, "`CustomEmail`"],
    ["L003", "event User {}", 7, "`CustomUser`"],
    ["L003", "policy is_admin = user.role == Owner", 8, "Rename this policy"],
    ["L003", "listener e on Paid endpoint e GET /a public output Json", 29, "Rename this endpoint"],
    ["L003", field("a: A | B | A"), 37, "second `A`"],
    ["L003", "event E { a: Int, a: Int }", 19, "second `a`"],
    ["L003", "policy p = user.role in [Owner, Owner]", 33, "second `Owner`"],
    ["L003", endpoint("public output Json errors A | A"), 49, "second `A`"],
    ["L003", endpoint("public output Json uses db, db"), 47, "second `db`"],
    ["L003", endpoint("policy is_admin output Json emits Paid, Paid"), 59, "second `Paid`"],
    ["L003", endpoint("public input { x: Int } output Json", "GET /:x/:x"), 20, "second `x`"],
    // Different names in Ananke that would be the same in the generated code.
    ["L003", "entity InvoiceS global {} entity Invoice_s global {}", 34, "Rename `Invoice_s`"],
    ["L003", "event EOutput {} endpoint e GET /a public output Json", 27, "Rename `e`"],
    ["L003", "listener do_it on Paid endpoint doIt GET /a public output Json", 33, "Rename `doIt`"],
    ["L003", "listener foo on Paid listener fOo on Paid", 31, "Rename `fOo`"],
    ["L003", field("plan: Id<Plan> plan_id: Int"), 41, "Rename `plan_id`"],
    ["L003", field("tenant: Id<Plan>"), 26, "Rename `tenant`"],
    ["L010", "entity A {}", 8, "`entity A tenant_scoped {`"],
    ["L011", field("tenant_id: String"), 26, "Remove the field `tenant_id`"],
    ["L011", "entity A global { created_at: Timestamp }", 19, "Remove the field"],
    ["L011", field("owner: Option<Id<Tenant>>"), 26, "Remove the field `owner`"],
    ["L012", "entity A global { i: Option<Id<Invoice>> }", 32, "`entity A tenant_scoped {`"],
    ["L012", "entity A global { u: Id<User> }", 25, "`entity A tenant_scoped {`"],
    ["L013", "roles { Member }", 1, "Move these roles to a.ananke:1"],
    ["L014", field("a: Int @default(1.5)"), 42, "`@default(0)`"],
    ["L014", field("a: Int @default(2147483648)"), 42, "`@default(0)`"],
    ["L014", field("a: String @default(1)"), 45, '`@default("text")`'],
    ["L014", field("a: Bool @default(yes)"), 43, "`@default(false)`"],
    ["L014", field('a: Date @default("2026-02-30")'), 43, '`@default("2026-01-31")`'],
    ["L014", field("a: Timestamp @default(now)"), 48, "`@default("],
    ["L014", field('a: Email @default("nobody")'), 44, '`@default("team@example.com")`'],
    ["L014", field("a: Money @default(0)"), 44, "set the value in the handler"],
    ["L014", field('a: Draft | Sent @default("Sent")'), 51, "Write `@default(Sent)`"],
    ["L014", field("a: Draft | Sent @default(Snet)"), 51, "Write `@default(Sent)`"],
    ["L014", field("a: Option<Int> @default(true)"), 50, "`@default(0)`"],
    ["L015", field("a: Option<Email> @unique"), 43, "`a: Email @unique`"],
    ["L015", field("a: Int @unique @default(0)"), 33, "Remove `@default` or `@unique`"],
    ["L015", field("a: Int @unique @index"), 41, "Remove `@index`"],
    ["L015", field("a: Int @index @index"), 40, "Keep one `@index`"],
    ["L015", field("a: List<Int> @index"), 39, "Remove `@index`"],
    ["L015", field("a: Option<Json> @unique"), 42, "Remove `@unique`"],
    ["L020", endpoint("output Json"), 10, "Add `policy is_admin`"],
    [
      "L021",
      endpoint("policy admin output Json"),
      26,
      "Use `is_admin`, or declare `policy admin =",
    ],
    ["L021", endpoint("policy is_admn output Json"), 26, "Replace `is_admn` with `is_admin`"],
    ["L022", endpoint("public output Json", "GET /a/:id"), 19, "`input { id: String }`"],
    [
      "L022",
      endpoint("policy is_admin input { n: Int } output Json", "GET /invoices/:id"),
      26,
      "`input { id: Id<Invoice>, n: Int }`",
    ],
    ["L024", "policy p = not (user.role == Admn)", 30, "Replace `Admn` with `Admin`"],
    ["L024", "policy p = user.role in [Owner, Guest]", 33, "or add `Guest` to `roles`"],
    ["L025", endpoint("public policy is_admin output Invoice emits Paid"), 19, "Remove `public`"],
    ["L026", endpoint("public output Invoice"), 33, "Replace `public` with `policy is_admin`"],
    ["L026", endpoint("public input { i: Id<Invoice> } output Json"), 40, "Replace `public`"],
    ["L026", endpoint("public output List<User>"), 38, "Replace `public`"],
    ["L027", endpoint("public output Json uses clok"), 43, "Replace `clok` with `clock`"],
    ["L027", "listener l on Paid uses smtp", 25, "Use `db`, `email`, `http` or `clock`"],
    ["L028", endpoint("public input { x: Text } output Json", "GET /:x"), 38, "`x: String`"],
    ["L030", endpoint("policy is_admin output Json emits Piad"), 53, "Replace `Piad` with `Paid`"],
    ["L030", "listener l on Invoice", 15, "Declare `event Invoice"],
    ["L031", endpoint("public output Json emits Paid"), 44, "Remove"],
  ])("%s %s", (code, source, col, fix) => {
    const diagnostics = inContext(source);
    expect(diagnostics.map((d) => `${d.code} ${d.line}:${d.col}`)).toEqual([`${code} 2:${col}`]);
    expect(diagnostics[0]?.fix).toContain(fix);
  });

  test("have the documented shape", () => {
    expect(inContext("endpoint list GET /a\n  public\n  output List<Invoice>")).toEqual([
      {
        code: "L026",
        severity: "error",
        file: "a.ananke",
        line: 4,
        col: 15,
        symbol: "list",
        message: "Public endpoint cannot reference `Invoice`, which belongs to a tenant",
        fix: "Replace `public` with `policy is_admin`",
      },
    ]);
  });

  test("the same route with other parameter names is L023", () => {
    const [error, ...rest] = inContext(
      "endpoint a GET /x/:id public input { id: Int } output Json\n" +
        "endpoint b GET /x/:n public input { n: Int } output Json",
    );
    expect(rest).toEqual([]);
    expect(error).toMatchObject({ code: "L023", line: 3, symbol: "b" });
    expect(error?.message).toBe("`GET /x/:n` is already handled by `a` at a.ananke:2");
  });

  test("duplicates are found across files and point to the first declaration", () => {
    const [error, ...rest] = diagnose(CONTEXT, "\nentity Plan global {}");
    expect(rest).toEqual([]);
    expect(error).toMatchObject({ code: "L003", file: "b.ananke", line: 2, symbol: "Plan" });
    expect(error?.message).toContain("the entity at a.ananke:1");
  });

  test("every problem is reported in one run, in source order", () => {
    const diagnostics = inContext(
      "endpoint e GET /a/:x\n  policy nope\n  output Nope\n  uses nope\n  emits Nope\nentity B { id: Int }",
    );
    expect(diagnostics.map(({ code, line }) => `${code}:${line}`)).toEqual([
      "L022:2",
      "L021:3",
      "L002:4",
      "L027:5",
      "L030:6",
      "L010:7",
      "L011:7",
    ]);
  });
});

describe("syntax errors", () => {
  test("hold back the semantic checks of the whole project", () => {
    const codes = diagnose("roles { A }\nentity Broken {{", "listener l on Missing").map(
      ({ code, file }) => `${file} ${code}`,
    );
    expect(new Set(codes)).toEqual(new Set(["a.ananke L001"]));
  });

  test("bytes that are not UTF-8 are reported where they are", () => {
    const bytes = Uint8Array.from([...new TextEncoder().encode("roles { A }\n// é"), 0xff]);
    expect(checkProject([{ file: "a.ananke", bytes }])).toMatchObject([
      { code: "L001", line: 2, col: 5 },
    ]);
  });

  test("a byte-order mark is reported", () => {
    expect(diagnose("﻿roles { A }")).toMatchObject([{ code: "L001", line: 1, col: 1 }]);
  });
});

describe("spelling suggestions", () => {
  test("edit distance counts a swap as one edit", () => {
    expect(editDistance("", "abc")).toBe(3);
    expect(editDistance("Paid", "Piad")).toBe(1);
    expect(editDistance("kitten", "sitting")).toBe(3);
  });

  test("picks the closest name, ignores case, and gives up beyond 2 edits", () => {
    expect(closest("Custmer", ["Customs", "Customer"])).toBe("Customer");
    expect(closest("INVOICE", ["Invoice"])).toBe("Invoice");
    expect(closest("Invoixxx", ["Invoice"])).toBeNull();
    expect(closest("smtp", ["http"])).toBeNull();
  });
});
