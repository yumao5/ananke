// Generates context.ts: the types of the handlers. The ctx of each one has only what it declared.
import type { EndpointDecl, ListenerDecl } from "../ast.ts";
import { type Handled, indent, type Model, SERVICES, uses } from "./model.ts";
import { databaseOf } from "./modules.ts";
import { typeName } from "./naming.ts";
import { GENERATED_HEADER } from "./source.ts";

export function generateContext({ endpoints, listeners }: Model): string {
  const blocks = [...endpoints.map(endpointTypes), ...listeners.map(listenerTypes)];
  const handlers = [...endpoints, ...listeners].map(
    ({ decl }) => `${decl.name.text}: ${typeName(decl.name.text)}Handler;\n`,
  );
  const used = SERVICES.filter(([effect]) =>
    [...endpoints, ...listeners].some(({ decl }) => uses(decl, effect)),
  ).map(([effect]) => `"${effect}"`);
  const body = `${blocks.join("\n")}
/** Every handler, by the name in its declaration. */
export type Handlers = {
${indent(handlers.join(""))}};

/** What createApp in routes.ts needs. */
export type AppOptions = ServerOptions<Role, Events>${used.length === 0 ? "" : ` & Pick<Services, ${used.join(" | ")}>`};
`;
  const mentions = (name: string) => new RegExp(`\\b${name}\\b`).test(body);
  const databases = ["publicDb", "tenantDb"].filter(mentions);
  const runtime = [
    "Clock",
    "EmailSender",
    "Emit",
    "EventEnvelope",
    "HttpClient",
    "Identity",
    "Result",
    "ScopedDb",
    "Services",
  ].filter(mentions);
  return `${GENERATED_HEADER}
${runtime.length === 0 ? "" : `import type { ${runtime.join(", ")} } from "@anankejs/runtime";\n`}import type { ServerOptions } from "@anankejs/runtime/server";
import type { Events } from "./events.ts";
${databases.length === 0 ? "" : `import type { ${databases.join(", ")} } from "./modules.ts";\n`}import type { Role } from "./policies.ts";
${mentions("types") ? 'import type * as types from "./types.ts";\n' : ""}
${body}`;
}

function endpointTypes({ decl, comment, module }: Handled<EndpointDecl>): string {
  const name = typeName(decl.name.text);
  const isPublic = decl.public !== null;
  const events = decl.emits.map(({ text }) => `"${text}"`);
  const errors = decl.errors.map(({ text }) => `"${text}"`);
  const result = [`types.${name}Output`, ...(errors.length === 0 ? [] : [errors.join(" | ")])];
  return `${comment}
${contextType(name, [
  ...(isPublic ? [] : ["user: Identity<Role>;"]),
  ...(uses(decl, "db") ? [`db: ScopedDb<typeof ${databaseOf(module, isPublic)}>;`] : []),
  ...serviceFields(decl),
  ...(events.length === 0 ? [] : [`emit: Emit<Events, ${events.join(" | ")}>;`]),
])}
export type ${name}Handler = (
  input: types.${name}Input,
  ctx: ${name}Context,
) => Promise<Result<${result.join(", ")}>>;
`;
}

function listenerTypes({ decl, comment, module }: Handled<ListenerDecl>): string {
  const name = typeName(decl.name.text);
  return `${comment}
${contextType(name, [
  ...(uses(decl, "db") ? [`db: ScopedDb<typeof ${databaseOf(module, false)}>;`] : []),
  ...serviceFields(decl),
])}
export type ${name}Handler = (
  event: EventEnvelope<types.${typeName(decl.event.text)}>,
  ctx: ${name}Context,
) => Promise<void>;
`;
}

function contextType(name: string, fields: readonly string[]): string {
  const body =
    fields.length === 0
      ? "Record<never, never>"
      : `{\n${fields.map((field) => `  ${field}\n`).join("")}}`;
  return `export type ${name}Context = ${body};`;
}

function serviceFields(decl: EndpointDecl | ListenerDecl): string[] {
  return SERVICES.filter(([effect]) => uses(decl, effect)).map(
    ([effect, type]) => `${effect}: ${type};`,
  );
}
