// Generates routes.ts: the definition of every endpoint, and the Hono app that serves them.
import type { EndpointDecl } from "../ast.ts";
import { contextValue, serviceValues } from "./events.ts";
import { type Handled, indent, type Model, uses } from "./model.ts";
import { databaseOf } from "./modules.ts";
import { typeName } from "./naming.ts";
import { GENERATED_HEADER } from "./source.ts";

export function generateRoutes({ endpoints, listeners }: Model): string {
  const handled = [...endpoints, ...listeners];
  const imports = handled.map(
    ({ decl, path }) =>
      `import handle${typeName(decl.name.text)} from ${JSON.stringify(`../${path}.ts`)};\n`,
  );
  const ordered = [...endpoints].sort((a, b) =>
    comparePaths(shapeOf(a.decl.path.text), shapeOf(b.decl.path.text)),
  );
  const tables = [
    ...(endpoints.some(({ decl }) => decl.public !== null && uses(decl, "db")) ? ["publicDb"] : []),
    ...(endpoints.some(({ decl }) => decl.public === null && uses(decl, "db")) ? ["tenantDb"] : []),
  ];
  const hasPolicies = endpoints.some(({ decl }) => decl.policy !== null);
  return `${GENERATED_HEADER}
import { createServer } from "@anankejs/runtime/server";
${imports.join("")}import type { AppOptions, Handlers } from "./context.ts";
${listeners.length === 0 ? "" : 'import { registerListeners } from "./events.ts";\n'}${tables.length === 0 ? "" : `import { ${tables.join(", ")} } from "./modules.ts";\n`}${hasPolicies ? 'import { policies } from "./policies.ts";\n' : ""}${endpoints.length === 0 ? "" : 'import * as types from "./types.ts";\n'}
export const endpoints = {
${indent(endpoints.map(definition).join(""))}} as const;

/** The application. Tests can replace handlers with \`overrides\`. */
export function createApp(options: AppOptions, overrides: Partial<Handlers> = {}) {
  const handlers: Handlers = {
${indent(handled.map(({ decl }) => `${decl.name.text}: handle${typeName(decl.name.text)},\n`).join(""), 4)}    ...overrides,
  };
  const server = createServer(options);
${listeners.length === 0 ? "" : "  registerListeners(options, handlers);\n"}
  // The first path that matches wins, so fixed paths come before those with parameters.
${indent(ordered.map(registration).join(""))}
  return server.app;
}
`;
}

function definition({ decl, comment }: Handled<EndpointDecl>): string {
  const name = typeName(decl.name.text);
  return `${comment}
${decl.name.text}: {
  method: "${decl.method}",
  path: "${decl.path.text}",
${decl.policy === null ? "" : `  policy: policies.${decl.policy.text},\n`}  input: types.${name}Input,
  output: types.${name}Output,
  errors: [${decl.errors.map(({ text }) => `"${text}"`).join(", ")}],
},
`;
}

function registration({ decl, module }: Handled<EndpointDecl>): string {
  const name = decl.name.text;
  const isPublic = decl.public !== null;
  const scope = [
    ...(isPublic ? [] : ["user"]),
    ...(uses(decl, "db") ? ["db"] : []),
    ...(decl.emits.length === 0 ? [] : ["emit"]),
  ];
  const tables = uses(decl, "db") ? databaseOf(module, isPublic) : "{}";
  return `server.${isPublic ? "publicEndpoint" : "endpoint"}(endpoints.${name}, ${tables}, (input${scope.length === 0 ? "" : `, { ${scope.join(", ")} }`}) =>
  handlers.${name}(input, ${contextValue([...scope, ...serviceValues(decl)])}),
);
`;
}

/** `/a/:id` becomes `01`: a 0 for each fixed segment, a 1 for each parameter. */
function shapeOf(path: string): string {
  return path
    .split("/")
    .slice(1)
    .map((segment) => (segment.startsWith(":") ? "1" : "0"))
    .join("");
}

/**
 * Puts a fixed segment before a parameter in the same place: /a/new before /a/:id. Compares the
 * shapes as texts, so that the order is the same from both sides, also for paths of other lengths:
 * sorting depends on that. Paths of one shape stay as declared; no request matches two of them.
 */
function comparePaths(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
