// The generated/ directories in apps/ are the snapshots of the generated code. They are part of
// real applications: `tsc -b` checks them, and their own tests run with all the others.
// Separate from the tests that import them, so that it can create them.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { checkHandlers } from "../src/boundary/index.ts";
import { generate } from "../src/codegen/index.ts";
import { analyzeProject, readProject } from "../src/project.ts";

describe.each(["invoicing", "all-types"])("%s", (name) => {
  const root = fileURLToPath(new URL(`./apps/${name}`, import.meta.url));
  const { files, modules, diagnostics } = analyzeProject(readProject(root));
  const { generated, stubs } = generate(files, modules);

  test("generated/ is what anankec generates", async () => {
    expect(diagnostics).toEqual([]);
    for (const [path, text] of generated) {
      await expect(text).toMatchFileSnapshot(`./apps/${name}/${path}`);
    }
    const found = readdirSync(`${root}/generated`, { recursive: true, encoding: "utf8" });
    expect(found.filter((path) => path.includes(".")).sort()).toEqual(
      [...generated.keys()]
        .filter((path) => path.startsWith("generated/"))
        .map((path) => path.replace("generated/", ""))
        .sort(),
    );
  });

  if (name === "all-types") {
    test("its handlers are the generated stubs, which still need tests", async () => {
      for (const [path, text] of stubs) expect(readFileSync(`${root}/${path}`, "utf8")).toBe(text);
      const codes = checkHandlers(root, files).map(({ code, symbol }) => `${code} ${symbol}`);
      const names = files.flatMap(({ declarations }) =>
        declarations.flatMap((decl) =>
          decl.kind === "endpoint" || decl.kind === "listener" ? [`L040 ${decl.name.text}`] : [],
        ),
      );
      expect(codes).toEqual(names);
    });
  } else {
    test("its handlers pass anankec check", () => {
      expect(checkHandlers(root, files)).toEqual([]);
    });
  }
});
