import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "generated/tests/**/*.test.ts"],
    // Creating a test database takes a while on a slow machine such as CI.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
