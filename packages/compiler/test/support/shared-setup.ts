// Runs before each test file of a project that shared.config.ts runs.
import { closeTestDatabases } from "@anankejs/runtime/testing";
import { afterAll } from "vitest";

// Otherwise the databases of all files stay in the one process, which then needs several GB.
afterAll(async () => {
  await closeTestDatabases();
  globalThis.gc?.();
});
