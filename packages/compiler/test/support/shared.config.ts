// Runs the tests of a project in one process, where the test files share modules. Starting PGlite once
// instead of once per file saves most of the time. Only for projects that we wrote: a test file can
// see what another one left in a module. Use it with VITEST_MAX_WORKERS=1: a second process would start
// PGlite again.
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { defineConfig, mergeConfig } from "vitest/config";

const { default: project } = await import(
  pathToFileURL(join(process.cwd(), "vitest.config.ts")).href
);

export default mergeConfig(
  project,
  defineConfig({
    root: process.cwd(),
    test: {
      isolate: false,
      execArgv: ["--expose-gc"],
      setupFiles: [fileURLToPath(new URL("./shared-setup.ts", import.meta.url))],
    },
  }),
);
