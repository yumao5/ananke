// Generates the output files of a project that passed the checks.
import type { SourceFile } from "../ast.ts";
import { generateModuleNotes } from "../describe.ts";
import { withManifest } from "../hashes.ts";
import type { Module } from "../modules.ts";
import { generateClient } from "./client.ts";
import { generateContext } from "./context.ts";
import { generateEvents } from "./events.ts";
import { createModel } from "./model.ts";
import { generateModules } from "./modules.ts";
import { generateOpenApi } from "./openapi.ts";
import { generatePolicies } from "./policies.ts";
import { generateRoutes } from "./routes.ts";
import { generateSchema } from "./schema.ts";
import { generateSecurityTests } from "./security-tests.ts";
import { GENERATED_HEADER } from "./source.ts";
import { generateStubs } from "./stubs.ts";
import { generateTesting } from "./testing.ts";
import { generateTypes } from "./types.ts";

/** Paths in it are relative to where drizzle-kit runs, which is the project root. */
const DRIZZLE_CONFIG = `${GENERATED_HEADER}
// After each build, run: drizzle-kit generate --config generated/drizzle.config.ts
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./generated/schema.ts",
  out: "./migrations",
});
`;

/** Contents of files, by path relative to the project root. */
export type Output = {
  /** Everything in generated/ and the MODULE.md files, replaced by every build. */
  generated: Map<string, string>;
  /** Handlers and business tests, only written when they do not exist yet. */
  stubs: Map<string, string>;
};

export function generate(files: readonly SourceFile[], modules: readonly Module[]): Output {
  const model = createModel(files, modules);
  return {
    generated: withManifest(
      new Map([
        ["generated/types.ts", generateTypes(files, model.roles)],
        ["generated/schema.ts", generateSchema(files, model.roles)],
        ["generated/drizzle.config.ts", DRIZZLE_CONFIG],
        ["generated/modules.ts", generateModules(model)],
        ["generated/policies.ts", generatePolicies(model)],
        ["generated/context.ts", generateContext(model)],
        ["generated/events.ts", generateEvents(model)],
        ["generated/routes.ts", generateRoutes(model)],
        ["generated/client.ts", generateClient(model)],
        ["generated/openapi.json", generateOpenApi(model)],
        ["generated/testing.ts", generateTesting(model)],
        ...generateSecurityTests(model).map(([name, text]): [string, string] => [
          `generated/tests/${name}`,
          text,
        ]),
        ...generateModuleNotes(model),
      ]),
    ),
    stubs: generateStubs(model),
  };
}
