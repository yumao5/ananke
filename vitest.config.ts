import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Starting a database takes a moment while the tests that run whole projects use the processor.
    testTimeout: 20_000,
    include: [
      "packages/*/test/**/*.test.ts",
      "evals/test/**/*.test.ts",
      "examples/*/src/**/*.test.ts",
      "examples/*/generated/tests/**/*.test.ts",
    ],
    passWithNoTests: true,
    // Creating a test database takes a while on a slow machine such as CI.
    hookTimeout: 60_000,
  },
});
