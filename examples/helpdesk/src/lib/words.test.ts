import { expect, test } from "vitest";
import { words } from "./words.ts";

test.each([
  ["The printer is on FIRE, the printer!", ["the", "printer", "is", "on", "fire"]],
  ["Error E-42", ["error", "e", "42"]],
  ["Ｃａｆé", ["café"]],
  [" ... ", []],
])("%j has the words %j", (text, expected) => {
  expect(words(text)).toEqual(expected);
});

test("splits a text without spaces", () => {
  // Where exactly depends on the version of ICU in Node.js.
  const found = words("打印机着火了");
  expect(found.join("")).toBe("打印机着火了");
  expect(found.length).toBeGreaterThan(1);
});
