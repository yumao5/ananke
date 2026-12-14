import { expect, test } from "vitest";
import { page } from "./page.ts";

test.each([
  [
    { limit: null, offset: null },
    { limit: 50, offset: 0 },
  ],
  [
    { limit: 10, offset: 20 },
    { limit: 10, offset: 20 },
  ],
  [
    { limit: 1000, offset: 0 },
    { limit: 100, offset: 0 },
  ],
  [
    { limit: 0, offset: -1 },
    { limit: 1, offset: 0 },
  ],
])("%j becomes %j", (input, expected) => {
  expect(page(input)).toEqual(expected);
});
