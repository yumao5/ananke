// Generates events.ts: the events with their payloads, and the registration of the listeners.
import { indent, type Model, SERVICES, uses } from "./model.ts";
import { databaseOf } from "./modules.ts";
import { typeName } from "./naming.ts";
import { GENERATED_HEADER } from "./source.ts";

export function generateEvents({ events, listeners }: Model): string {
  const payloads = events.map(
    ({ decl, comment }) => `${comment}\n${decl.name.text}: types.${typeName(decl.name.text)};\n`,
  );
  const registrations = listeners.map(({ decl, comment, module }) => {
    const name = decl.name.text;
    const hasDb = uses(decl, "db");
    return `${comment}
listen(options, "${decl.event.text}", "${name}", ${hasDb ? databaseOf(module, false) : "{}"}, (event${hasDb ? ", { db }" : ""}) =>
  handlers.${name}(event, ${contextValue([...(hasDb ? ["db"] : []), ...serviceValues(decl)])}),
);
`;
  });
  const type = `/** Events by name, with the type of their payload. */
export type Events = ${payloads.length === 0 ? "Record<never, never>" : `{\n${indent(payloads.join(""))}}`};
`;
  const typesImport = payloads.length === 0 ? "" : 'import type * as types from "./types.ts";\n';
  if (registrations.length === 0) {
    return `${GENERATED_HEADER}\n${typesImport}${typesImport === "" ? "" : "\n"}${type}`;
  }
  const schemaImport = listeners.some(({ decl }) => uses(decl, "db"))
    ? 'import { tenantDb } from "./modules.ts";\n'
    : "";
  return `${GENERATED_HEADER}
import { listen } from "@anankejs/runtime/server";
import type { AppOptions, Handlers } from "./context.ts";
${schemaImport}${typesImport}
${type}
/** Called by createApp in routes.ts. */
export function registerListeners(options: AppOptions, handlers: Handlers): void {
${indent(registrations.join("\n"))}}
`;
}

/** \`email: options.email\` for each declared side effect. */
export function serviceValues(decl: { uses: readonly { text: string }[] }): string[] {
  return SERVICES.filter(([effect]) => uses(decl, effect)).map(
    ([effect]) => `${effect}: options.${effect}`,
  );
}

export function contextValue(values: readonly string[]): string {
  return values.length === 0 ? "{}" : `{ ${values.join(", ")} }`;
}
