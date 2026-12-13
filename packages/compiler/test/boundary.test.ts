// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the code being checked has template strings
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { hasRealTest } from "../src/boundary/business-tests.ts";
import { checkImports } from "../src/boundary/imports.ts";

const reference = readFileSync(new URL("../../../docs/errors.md", import.meta.url), "utf8");
/** What L041 finds in a handler of the billing module. */
const found = (text: string, file = "src/handlers/billing/send_invoice.ts") =>
  checkImports(file, text).map(({ message }) => /`(.*?)`/.exec(message)?.[1]);

/** The TypeScript examples of a code in docs/errors.md. */
function examples(code: string): string[] {
  const section = reference.split(/^## /m).find((part) => part.startsWith(`${code}: `)) ?? "";
  return [...section.matchAll(/```ts\n([\s\S]*?)```/g)].map(([, text = ""]) => text);
}

describe("L041 imports", () => {
  test.each([
    "@anankejs/runtime",
    "zod",
    "node:crypto",
    "url",
    "../../../generated/context.ts",
    "../../../generated/types.ts",
    "./shared.ts",
    "../customers/names.ts",
    "../../lib/money.ts",
  ])("%s is allowed", (specifier) => {
    expect(found(`import { x } from "${specifier}";`)).toEqual([]);
  });

  test.each([
    "drizzle-orm",
    "drizzle-orm/pg-core",
    "pg",
    "postgres",
    "@electric-sql/pglite",
    "undici",
    "some-package",
    "@anankejs/runtime/server",
    "@anankejs/runtime/testing",
    "hono",
    "node:net",
    "node:http",
    "https",
    "node:child_process",
    "node:fs",
    "fs/promises",
    "node:module",
    "node:process",
    "../../../generated/schema.ts",
    "../../../generated/routes.ts",
    "../../../generated/testing.ts",
    "../../../package.json",
    "../../main.ts",
    "./send_invoice.test.ts",
    "/etc/hosts",
    "file:///etc/hosts",
    "#database",
  ])("%s is not", (specifier) => {
    expect(found(`import { x } from "${specifier}";`)).toEqual([specifier]);
  });

  test.each([
    'import pg from "pg";',
    "import pg from 'pg'",
    'import "pg";',
    'import * as db from "pg";',
    'import type { Pool } from "pg";',
    'import { type Pool,\n  Client as C } from "pg";',
    'export * from "pg";',
    'export { Pool } from "pg";',
    'import /* from "zod" */ pg from "p\\u0067";',
    'const a = `${`}`}`; import pg from "pg";',
    'const a = /["`]/; import pg from "pg";',
    'const a = `${{ b: `x` }.b} "`; import pg from "pg";',
    'const a = 4 / 2; const b = "/"; import pg from "pg";',
  ])("sees %s", (text) => {
    expect(found(text)).toEqual(["pg"]);
  });

  test("src/lib follows the same rules", () => {
    expect(found('import "pg"; import "./money.ts";', "src/lib/invoices.ts")).toEqual(["pg"]);
  });
});

describe("L041 globals", () => {
  test.each([
    ['await fetch("https://example.com");', ["fetch"]],
    ["const url = process.env.URL;", ["process"]],
    ["const get = fetch; get(url);", ["fetch"]],
    ["const x = `${fetch(url)}`;", ["fetch"]],
    ["const x = { fetch };", ["fetch"]],
    ["const x = ok ? fetch : null;", ["fetch"]],
    ["\\u0066etch(url);", ["fetch"]],
    ['globalThis["fetch"](url);', ["globalThis"]],
    ['const pg = require("pg");', ["require"]],
    ['const pg = await import("pg");', ["import(...)"]],
    ['new Function("return process")();', ["Function"]],
    ['eval("1");', ["eval"]],
  ])("%s", (text, names) => {
    expect(found(text)).toEqual(names);
  });

  test.each([
    "await ctx.http.fetch(url);",
    "await ctx?.http?.fetch(url);",
    "// fetch(url) and process.env\n/* require('pg') */",
    'const text = "fetch(url)"; const other = `process.env`;',
    "const r = /fetch|process/;",
    "const x = { process: 1, fetch: 2 };",
    "const prefetch = fetched;",
  ])("%s is fine", (text) => {
    expect(found(text)).toEqual([]);
  });

  test("the position is that of the name", () => {
    const [problem] = checkImports(
      "src/handlers/a.ts",
      'const a = "é😀";\nconst b = "😀" + fetch;',
    );
    expect(problem?.pos).toEqual({ line: 2, col: 17 });
  });
});

describe("L040", () => {
  test.each([
    ['test("x", () => {});', true],
    ['it("x", () => {});', true],
    ['test.each([1])("x", () => {});', true],
    ['test.todo("x"); test("y", () => {});', true],
    ['test.todo("x");', false],
    ['test.skip("x", () => {});', false],
    ['// test("x")\nconst a = "test(1)";', false],
    ["/x/.test(a);", false],
    ["", false],
  ])("%s", (text, real) => {
    expect(hasRealTest(text)).toBe(real);
  });
});

describe("docs/errors.md", () => {
  test("the examples of L040 and L041 fail and pass as they say", () => {
    expect(examples("L040").map(hasRealTest)).toEqual([false, true]);
    expect(examples("L041").map((text) => found(text))).toEqual([["drizzle-orm", "fetch"], []]);
  });
});
