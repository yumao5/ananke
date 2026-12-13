// What would be published. `pnpm test:packages` installs it and tries it.
import { existsSync, readFileSync } from "node:fs";
import { RUNTIME_VERSION } from "@anankejs/runtime";
import { expect, test } from "vitest";
import { z } from "zod";
import { COMPILER_VERSION } from "../src/index.ts";

const Package = z.object({
  version: z.string(),
  license: z.string(),
  files: z.array(z.string()),
  bin: z.record(z.string(), z.string()).default({}),
  exports: z.record(z.string(), z.string()),
  publishConfig: z.object({
    tag: z.string(),
    bin: z.record(z.string(), z.string()).default({}),
    exports: z.record(z.string(), z.object({ types: z.string(), default: z.string() })),
  }),
});
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const built = (source: string, extension: string) =>
  source.replace("./src/", "./dist/").replace(/\.ts$/, extension);

test.each(["compiler", "runtime"])("%s publishes the built form of what it exports", (name) => {
  const { exports, bin, files, license, publishConfig } = Package.parse(
    JSON.parse(read(`packages/${name}/package.json`)),
  );
  const expected = Object.entries(exports).map(([path, source]) => [
    path,
    { types: built(source, ".d.ts"), default: built(source, ".js") },
  ]);
  expect(publishConfig.exports).toEqual(Object.fromEntries(expected));
  const commands = Object.entries(bin).map(([command, source]) => [command, built(source, ".js")]);
  expect(publishConfig.bin).toEqual(Object.fromEntries(commands));
  expect(publishConfig.tag).toBe("alpha");
  expect(files).toContain("dist");
  // scripts/build-package.ts copies the text into the package.
  expect(read("LICENSE")).toContain(`${license} License`);
  for (const source of [...Object.values(exports), ...Object.values(bin)]) {
    expect(existsSync(new URL(`../../${name}/${source}`, import.meta.url))).toBe(true);
  }
});

test("one version everywhere, which the changelog describes", () => {
  for (const name of ["compiler", "runtime"]) {
    expect(Package.parse(JSON.parse(read(`packages/${name}/package.json`))).version).toBe(
      COMPILER_VERSION,
    );
  }
  expect(RUNTIME_VERSION).toBe(COMPILER_VERSION);
  expect(read("CHANGELOG.md")).toContain(`## ${COMPILER_VERSION}`);
});
