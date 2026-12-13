import { describe, expect, test } from "vitest";
import { KEYWORDS, lex } from "../src/lexer.ts";

const texts = (source: string) =>
  lex(source)
    .tokens.slice(0, -1)
    .map(({ kind, text }) => [kind, text]);

describe("tokens", () => {
  test("tells keywords, identifiers and punctuation apart", () => {
    expect(texts("entity Invoice2 { a_b: List<Text> }")).toEqual([
      ["keyword", "entity"],
      ["ident", "Invoice2"],
      ["punct", "{"],
      ["ident", "a_b"],
      ["punct", ":"],
      ["ident", "List"],
      ["punct", "<"],
      ["ident", "Text"],
      ["punct", ">"],
      ["punct", "}"],
    ]);
  });

  test("keywords are case-sensitive, and type and side-effect names are not keywords", () => {
    expect(KEYWORDS.size).toBe(22);
    expect(texts("Entity Email db clock").every(([kind]) => kind === "ident")).toBe(true);
  });

  test("reads `==` as one token and `=` as another", () => {
    expect(texts("== =")).toEqual([
      ["punct", "=="],
      ["punct", "="],
    ]);
  });

  test("reads integers and decimals, with a sign", () => {
    expect(texts("0 -12 12.50 -0.5")).toEqual([
      ["integer", "0"],
      ["integer", "-12"],
      ["decimal", "12.50"],
      ["decimal", "-0.5"],
    ]);
  });

  test("decodes string escapes", () => {
    expect(texts(String.raw`"a\"b\\c\n\t"`)).toEqual([["string", 'a"b\\c\n\t']]);
  });

  test("reads a path as a single token, and `//` as a comment", () => {
    expect(texts("/ /invoices/:id/send // note /x")).toEqual([
      ["path", "/"],
      ["path", "/invoices/:id/send"],
    ]);
  });
});

describe("positions", () => {
  test("count from 1, with a tab as one column and CRLF as one line break", () => {
    const { tokens, problems } = lex("a\r\n\tb\n\n  c");
    expect(problems).toEqual([]);
    expect(tokens.map(({ pos }) => [pos.line, pos.col])).toEqual([
      [1, 1],
      [2, 2],
      [4, 3],
      [4, 4],
    ]);
  });

  test("count code points, not UTF-16 units", () => {
    expect(lex('"😀é" x').tokens[1]?.pos).toEqual({ line: 1, col: 6 });
  });
});

describe("lexical errors", () => {
  test.each([
    ["﻿roles", 1, "without a byte-order mark", "without a BOM"],
    ["a # comment", 3, "found `#`", "`//`"],
    ["a /* x */ b", 3, "found a block comment", "`//`"],
    ["a\rb", 2, "U+000D", "Remove U+000D"],
    ["naïve", 3, "`ï`", "Remove `ï`"],
    ["a;", 2, "no `;`", "Remove the `;`"],
    ["Text?", 5, "`Option<T>`", "`Option<Text>`"],
    ["note?: Text", 5, "`Option<T>`", "`note: Option<T>`"],
    ["'x'", 1, "double-quoted", '`"..."`'],
    ['"abc', 1, "close the string", '`"abc"`'],
    ['"a\\qb"', 3, "one of the escapes", "`\\\\`"],
    ["007", 1, "found `007`", "Write `7`"],
    ["12abc", 1, "found `12abc`", "Write `12`"],
    ["1.", 1, "found `1.`", "Write `1`"],
    ["/invoices/", 1, "without a trailing `/`", "`/invoices`"],
    ["/Invoices/{invoiceId}", 1, "found `Invoices`", "`/invoices/:invoice_id`"],
    ["/a//b", 1, "found ``", "`/a/b`"],
    ["/a?x=1", 1, "found `a?x=1`", "`/a`"],
    ["/e/:event", 1, "reserved word `event`", "`/e/:event_id`"],
  ])("%j", (source, col, message, fix) => {
    const { problems } = lex(source);
    expect(problems).toHaveLength(1);
    expect(problems[0]?.pos).toEqual({ line: 1, col });
    expect(problems[0]?.message).toContain(message);
    expect(problems[0]?.fix).toContain(fix);
  });

  test("suggested paths are themselves valid", () => {
    for (const path of ["/A/", "/{X}/b", "/:1", "/a.b/<userId>", "/:/x", "/:event", "/?q"]) {
      const fix = lex(path).problems[0]?.fix ?? "";
      const suggestion = /`(.*)`/.exec(fix)?.[1] ?? "missing";
      expect([path, lex(suggestion).problems]).toEqual([path, []]);
    }
  });
});
