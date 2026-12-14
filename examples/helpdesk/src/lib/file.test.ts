import { expect, test } from "vitest";
import { checkFile, MAX_BYTES } from "./file.ts";

const file = { name: "log.txt", content_type: "text/plain", base64: "aGVsbG8=" };

test("a valid file has its size in bytes", () => {
  expect(checkFile(file)).toBe(5);
  expect(checkFile({ ...file, base64: "" })).toBe(0);
  expect(checkFile({ ...file, base64: Buffer.alloc(MAX_BYTES).toString("base64") })).toBe(
    MAX_BYTES,
  );
});

test.each([
  { name: "" },
  { name: "../passwd" },
  { name: "a\r\nb" },
  { content_type: "text" },
  { content_type: "text/plain\r\nx: y" },
  { base64: "aGVsbG8" },
  { base64: "not base64!!" },
  { base64: "=" },
])("%j is not valid", (change) => {
  expect(checkFile({ ...file, ...change })).toBe("InvalidFile");
});

test("a file can be too large", () => {
  const base64 = Buffer.alloc(MAX_BYTES + 1).toString("base64");
  expect(checkFile({ ...file, base64 })).toBe("TooLarge");
});
