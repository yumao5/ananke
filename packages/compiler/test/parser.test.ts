import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import type { Declaration } from "../src/ast.ts";
import { lex } from "../src/lexer.ts";
import { parse } from "../src/parser.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const fullExample = read("./fixtures/full-example.ananke");

/** Parses source that must be valid. */
function valid(source: string): Declaration[] {
  const { ast, diagnostics } = parse(source, "test.ananke");
  expect(diagnostics).toEqual([]);
  return ast.declarations;
}

/** Parses one valid declaration of the given kind. */
function one<K extends Declaration["kind"]>(kind: K, source: string) {
  const [declaration, ...rest] = valid(source);
  expect(rest).toEqual([]);
  if (declaration === undefined || !isKind(declaration, kind)) {
    throw new Error(`expected one ${kind}`);
  }
  return declaration;
}

function isKind<K extends Declaration["kind"]>(
  declaration: Declaration,
  kind: K,
): declaration is Extract<Declaration, { kind: K }> {
  return declaration.kind === kind;
}

const errorsOf = (source: string) => parse(source, "test.ananke").diagnostics;
const names = (list: { text: string }[]) => list.map(({ text }) => text);

const fieldType = (type: string) => one("entity", `entity A global { x: ${type} }`).fields[0]?.type;
const attributes = (text: string) =>
  one("entity", `entity A global { x: Int ${text} }`).fields[0]?.attributes;
const policy = (expr: string) => one("policy", `policy p = ${expr}`).expr;

/** Writes a policy expression with full parentheses, to show how it was grouped. */
function grouping(expr: ReturnType<typeof policy>): string {
  switch (expr.kind) {
    case "role_eq":
      return expr.role.text;
    case "role_in":
      return `[${names(expr.roles).join(" ")}]`;
    case "not":
      return `(not ${grouping(expr.operand)})`;
    default:
      return `(${expr.operands.map(grouping).join(` ${expr.kind} `)})`;
  }
}

describe("full example", () => {
  test("is the one in docs/spec.md", () => {
    const block = /```ananke\n([\s\S]*?)```/.exec(read("../../../docs/spec.md"))?.[1];
    expect(fullExample).toBe(block);
  });

  test("parses to the snapshot", () => {
    expect(valid(fullExample)).toMatchSnapshot();
  });

  test("parses the same with CRLF line endings", () => {
    expect(valid(fullExample.replaceAll("\n", "\r\n"))).toEqual(valid(fullExample));
  });

  test("has the same declarations when written on one line", () => {
    const flat = valid(fullExample.replace(/\s+/g, " "));
    expect(flat.map(({ kind }) => kind)).toEqual(valid(fullExample).map(({ kind }) => kind));
  });
});

describe("declarations", () => {
  test("an empty file or one with only comments has none", () => {
    expect(valid("")).toEqual([]);
    expect(valid("// nothing here\n")).toEqual([]);
  });

  test("roles", () => {
    expect(names(one("roles", "roles { Owner Admin }").roles)).toEqual(["Owner", "Admin"]);
  });

  test("entity scope", () => {
    expect(one("entity", "entity A tenant_scoped {}").scope).toBe("tenant_scoped");
    expect(one("entity", "entity A global {}").scope).toBe("global");
  });

  test("an entity without a scope parses, so that the checker can report L010", () => {
    expect(one("entity", "entity A { x: Int }").scope).toBeNull();
  });

  test("a field may be named after a type or a side effect", () => {
    const { fields } = one("entity", "entity A global { email: Email db: Int }");
    expect(fields.map(({ name }) => name.text)).toEqual(["email", "db"]);
  });

  test("event with and without a payload", () => {
    const { fields } = one("event", "event Paid { invoice: Id<Invoice>, amount: Money }");
    expect(fields.map(({ name }) => name.text)).toEqual(["invoice", "amount"]);
    expect(one("event", "event Ping {}").fields).toEqual([]);
  });

  test("listener with and without uses", () => {
    expect(one("listener", "listener l on Paid").uses).toEqual([]);
    const listener = one("listener", "listener l on Paid uses db, email");
    expect([listener.event.text, ...names(listener.uses)]).toEqual(["Paid", "db", "email"]);
  });
});

describe("types, attributes and defaults", () => {
  test("nested type arguments", () => {
    expect(fieldType("Option<List<Id<A>>>")).toMatchObject({
      name: "Option",
      arg: { name: "List", arg: { name: "Id", arg: { name: "A", arg: null } } },
    });
  });

  test("unions, also as a type argument", () => {
    expect(fieldType("Draft | Sent")).toMatchObject({
      kind: "union",
      tags: [{ text: "Draft" }, { text: "Sent" }],
    });
    expect(fieldType("Option<Draft | Sent>")).toMatchObject({ arg: { kind: "union" } });
  });

  test("several attributes", () => {
    expect(attributes("@unique @index")?.map(({ kind }) => kind)).toEqual(["unique", "index"]);
  });

  test.each([
    ["-3", { kind: "integer", text: "-3" }],
    ["12.50", { kind: "decimal", text: "12.50" }],
    ['"a b"', { kind: "string", value: "a b" }],
    ["true", { kind: "boolean", value: true }],
    ["false", { kind: "boolean", value: false }],
    ["Draft", { kind: "tag", name: "Draft" }],
  ])("@default(%s)", (text, value) => {
    expect(attributes(`@default(${text})`)).toMatchObject([{ kind: "default", value }]);
  });
});

describe("policies", () => {
  test.each([
    ["user.role == A", "A"],
    ["user.role in [A, B]", "[A B]"],
    ["not user.role == A and user.role == B", "((not A) and B)"],
    ["user.role == A or user.role == B and user.role == C", "(A or (B and C))"],
    ["(user.role == A or user.role == B) and user.role == C", "((A or B) and C)"],
    ["not not (user.role == A)", "(not (not A))"],
    ["user.role == A or user.role == B or user.role == C", "(A or B or C)"],
  ])("%s", (source, expected) => {
    expect(grouping(policy(source))).toBe(expected);
  });
});

describe("endpoints", () => {
  test("all clauses", () => {
    const endpoint = one(
      "endpoint",
      `endpoint e POST /a/:id/b/:n
        policy p
        input { id: Id<A>, n: Int }
        output Option<A>
        errors NotFound | Gone
        uses db, http
        emits Paid, Sent`,
    );
    expect(endpoint).toMatchObject({
      method: "POST",
      path: {
        text: "/a/:id/b/:n",
        params: [
          { text: "id", pos: { line: 1, col: 20 } },
          { text: "n", pos: { line: 1, col: 26 } },
        ],
      },
      policy: { text: "p" },
      public: null,
      output: { name: "Option" },
    });
    expect(endpoint.input?.map(({ name }) => name.text)).toEqual(["id", "n"]);
    expect(names(endpoint.errors)).toEqual(["NotFound", "Gone"]);
    expect(names(endpoint.uses)).toEqual(["db", "http"]);
    expect(names(endpoint.emits)).toEqual(["Paid", "Sent"]);
  });

  test("the root path", () => {
    expect(one("endpoint", "endpoint e GET / public output Json").path.params).toEqual([]);
  });

  test("a policy declaration may follow an endpoint", () => {
    const source = "endpoint e GET /a public output Json\npolicy p = user.role == A";
    expect(valid(source).map(({ kind }) => kind)).toEqual(["endpoint", "policy"]);
  });

  test("no access, or both kinds, parses so that the checker can report L020 and L025", () => {
    expect(one("endpoint", "endpoint e GET /a output Json")).toMatchObject({
      policy: null,
      public: null,
    });
    for (const access of ["policy p public", "public policy p"]) {
      const endpoint = one("endpoint", `endpoint e GET /a ${access} output Json`);
      expect(endpoint.policy?.text).toBe("p");
      expect(endpoint.public).not.toBeNull();
    }
  });
});

describe("syntax errors", () => {
  test("have the documented shape", () => {
    expect(errorsOf("entity Invoice global {\n  amount Money\n}")).toEqual([
      {
        code: "L001",
        severity: "error",
        file: "test.ananke",
        line: 2,
        col: 10,
        symbol: "Invoice",
        message: "Expected `:`, found `Money`",
        fix: "Write `amount: Money`",
      },
    ]);
  });

  // Each source has exactly one mistake and must give exactly one error.
  test.each([
    ["model A {}", "1:1", "a declaration", "Remove `model`"],
    ["roles { A, B }", "1:10", "another role name", "without commas"],
    ["roles {}", "1:8", "at least one role", "`roles { Owner Admin Member }`"],
    ["roles { A\nentity B global {}", "2:1", "`}` to close `roles`", "Add `}`"],
    ["entity global {}", "1:8", "an entity name", "`Invoice`"],
    ["entity event global {}", "1:8", "not a reserved word", "`EventValue`"],
    ["entity A tenantscoped {}", "1:10", "`tenant_scoped`, `global`", "`entity A tenant_scoped {`"],
    ["entity A global tenant_scoped {}", "1:17", "`{` after the entity scope", "Keep one scope"],
    ["entity A global { x: Int, y: Int }", "1:25", "the next field", "Remove the `,`"],
    ["entity A global { event: Int }", "1:19", "not a reserved word", "`event_value`"],
    ["entity A global { user: Id<User> }", "1:19", "not a reserved word", "`user_id`"],
    ["entity A global { user: Option<Id<User>> }", "1:19", "not a reserved word", "`user_id`"],
    ["entity A global { x: Int\nentity B global {}", "2:1", "`}` to close", "Add `}`"],
    ["entity A global { x: Int[] }", "1:25", "`List<T>`", "`List<Int>`"],
    ["entity A global { x: Int? }", "1:25", "`Option<T>`", "`Option<Int>`"],
    ["entity A global { x: Option<Int }", "1:33", "`>`", "`Option<Int>`"],
    ["entity A global { x: A | }", "1:26", "a union tag", "`Draft | Sent | Paid`"],
    ["entity A global { x: Int @primary }", "1:27", "`unique`, `index` or `default`", "`@index`"],
    ["entity A global { x: Int @unique(1) }", "1:33", "no arguments", "Write `@unique`"],
    ["entity A global { x: Int @unique(x, y) }", "1:33", "no arguments", "only covers one field"],
    ["entity A global { x: Int @index(x, y) }", "1:32", "no arguments", "Write `@index`"],
    ["entity A global { x: Int @default }", "1:35", "`(`", "`@default(Draft)`"],
    ["entity A global { x: Int @default() }", "1:35", "a default value", "`@default(0)`"],
    ["entity A global { x: A | B = A }", "1:28", "`@default(...)`", "Write `@default(A)`"],
    ["event E { a: Int, }", "1:17", "no `,` after the last", "trailing `,`"],
    ["event E { a: Int b: Int }", "1:18", "`,` between fields", "with `,`"],
    ["event E { a: Int @unique }", "1:18", "`,` or `}`", "only entity fields"],
    ["policy p user.role == A", "1:10", "`=`", "`policy p = user.role in"],
    ["policy p = user.id == A", "1:17", "`role` after `user.`", "only test `user.role`"],
    ["policy p = user.role = A", "1:22", "`in` or `==`", "`user.role == Owner`"],
    ["policy p = user.role in [A, ]", "1:27", "no `,` after the last", "trailing `,`"],
    ["policy p = user.role in []", "1:26", "a role name", "`Owner`"],
    ["policy p = user.role == A && user.role == B", "1:27", "`and`", "Write `and`"],
    ["policy p = user.role == A || user.role == B", "1:27", "`or`", "Write `or`"],
    ["policy p = (user.role == A", "1:27", "`)`, found the end of the file", "`(user.role"],
    ["endpoint GET /a public output Json", "1:10", "an endpoint name", "`list_invoices`"],
    ["endpoint e get /a public output Json", "1:12", "an uppercase HTTP method", "Write `GET`"],
    ["endpoint e HEAD /a public output Json", "1:12", "an HTTP method", "before the path"],
    ["endpoint e GET public output Json", "1:16", "a path", "after the method"],
    ["endpoint e GET /a/ public output Json", "1:16", "without a trailing", "`/a`"],
    ["endpoint e GET /a public", "1:1", "an `output` clause", "  public\n  output Json"],
    ["endpoint e GET /a public input {} output Json", "1:26", "at least one field", "Remove"],
    ["endpoint e GET /a public output Json uses db email", "1:46", "`,` between", "with `,`"],
    ["endpoint e GET /a public output Json uses db,", "1:45", "no `,` after", "trailing `,`"],
    ["endpoint e GET /a public output Json errors A, B", "1:46", "`|` between", "with `|`"],
    ["endpoint e GET /a public output: Json", "1:32", "no `:` after `output`", "Remove the `:`"],
    ["endpoint e GET /a public output Json uses [db]", "1:43", "a side effect", "without brackets"],
    ["endpoint e GET /a public output Json returns", "1:38", "an endpoint clause", "in order"],
    ["listener l Paid", "1:12", "`on`", "`listener l on InvoicePaid`"],
    ["listener l on Paid emits X", "1:20", "`uses` or the next", "only `uses`"],
    ["listener l on Paid uses db uses email", "1:28", "at most one `uses`", "Merge"],
  ])("%j", (source, position, message, fix) => {
    const errors = errorsOf(source);
    expect(errors.map(({ line, col }) => `${line}:${col}`)).toEqual([position]);
    expect(errors[0]?.message).toContain(message);
    expect(errors[0]?.fix).toContain(fix);
  });

  test("an out-of-order clause gets a fix that parses, with every clause kept", () => {
    const source = `endpoint e POST /a/:id
  uses db, email
  output A
  policy p
  input { id: Id<A>, n: Int }
  errors NotFound`;
    const [error, ...rest] = errorsOf(source);
    expect(rest).toEqual([]);
    expect(error).toMatchObject({ line: 3, col: 3, symbol: "e" });
    expect(error?.message).toBe("Expected `output` before `uses`");
    expect(error?.fix).toBe(`Reorder the clauses:
endpoint e POST /a/:id
  policy p
  input { id: Id<A>, n: Int }
  output A
  errors NotFound
  uses db, email`);
    valid(error?.fix.replace("Reorder the clauses:", "") ?? "missing");
  });

  test("a repeated clause gets a fix that keeps the first one", () => {
    const [error, ...rest] = errorsOf("endpoint e GET /a\n  public\n  output A\n  output B");
    expect(rest).toEqual([]);
    expect(error).toMatchObject({ line: 4, col: 3 });
    expect(error?.message).toBe("Expected at most one `output` clause, found another");
    expect(error?.fix).toContain("endpoint e GET /a\n  public\n  output A");
    expect(error?.fix).not.toContain("output B");
  });
});

describe("recovery", () => {
  test("reports every error in one run and keeps what is valid", () => {
    const source = `roles { Owner }
entity A tenant_scoped {
  one Int
  two: Int
  three: = Int
  four: Int @nope
}
endpoint e GET /a
  public
  input { x Int, y: Int }
  output A
  uses
policy p = user.role is Owner
event Paid { a: Int }`;
    const { ast, diagnostics } = parse(source, "test.ananke");
    expect(diagnostics.map(({ line, symbol }) => [line, symbol])).toEqual([
      [3, "A"],
      [5, "A"],
      [6, "A"],
      [10, "e"],
      [13, "e"],
      [13, "p"],
    ]);
    expect(ast.declarations.map(({ kind }) => kind)).toEqual([
      "roles",
      "entity",
      "endpoint",
      "event",
    ]);
    expect(ast.declarations[1]).toMatchObject({
      fields: [{ name: { text: "two" } }, { name: { text: "four" } }],
    });
  });

  test("an error outside any declaration has an empty symbol", () => {
    expect(errorsOf("﻿roles { A }")).toMatchObject([{ line: 1, col: 1, symbol: "" }]);
  });

  test("any damaged token still gives errors instead of a crash or a hang", () => {
    const { tokens } = lex(fullExample);
    for (const { start, end } of tokens) {
      const before = fullExample.slice(0, start);
      const after = fullExample.slice(end);
      parse(before, "cut.ananke");
      parse(before + after, "deleted.ananke");
      parse(
        `${before} ${fullExample.slice(start, end)} ${fullExample.slice(start)}`,
        "twice.ananke",
      );
      for (const junk of ["{", "}", "|", ",", ":", "@", "<", "policy", "event", "0", "/x", '"']) {
        const { diagnostics } = parse(`${before} ${junk} ${after}`, "replaced.ananke");
        for (const { line, col, message, fix } of diagnostics) {
          expect(line).toBeGreaterThan(0);
          expect(col).toBeGreaterThan(0);
          expect(message).toMatch(/^Expected /);
          expect(fix).not.toBe("");
        }
      }
    }
  });
});
