// The example application. Its own tests run with all the others; this is the rest of its
// `pnpm verify`, because CI does not run `anankec check` yet.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { analyzeProject, readProject } from "../src/project.ts";

const root = fileURLToPath(new URL("../../../examples/invoicing", import.meta.url));

describe("examples/invoicing", () => {
  test("passes anankec check", () => {
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    const { status, stdout } = spawnSync(process.execPath, [cli, "check", root], {
      encoding: "utf8",
    });
    expect([stdout, status]).toEqual(["No errors in 4 files.\n", 0]);
  });

  test("has what the plan asks for", () => {
    const { files, modules } = analyzeProject(readProject(root));
    const count = (kind: string) =>
      files.flatMap(({ declarations }) => declarations).filter((decl) => decl.kind === kind).length;
    expect(modules.map(({ name }) => name.text)).toEqual(["customers", "billing", "notification"]);
    expect(count("entity")).toBeGreaterThanOrEqual(3);
    expect(count("endpoint")).toBeGreaterThanOrEqual(6);
    expect(count("event")).toBe(1);
    expect(count("listener")).toBe(1);
  });
});
