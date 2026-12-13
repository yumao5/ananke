// The declarations of a checked project by kind, with the names and paths derived from them.
import { posix } from "node:path";
import type {
  EndpointDecl,
  EntityDecl,
  EventDecl,
  ListenerDecl,
  PolicyDecl,
  SourceFile,
} from "../ast.ts";
import { type Module, moduleOf } from "../modules.ts";
import { creationOrder } from "./samples.ts";
import { sourceComment } from "./source.ts";

/** A declaration with the comment that names its source. */
export type Declared<T> = { decl: T; comment: string };
/** `module` is the directory under ananke/. `path` is that of the handler, relative to the project root and without `.ts`. */
export type Handled<T> = Declared<T> & { path: string; module: string };

export type Model = {
  modules: readonly Module[];
  roles: string[];
  entities: Declared<EntityDecl>[];
  events: Declared<EventDecl>[];
  policies: Declared<PolicyDecl>[];
  endpoints: Handled<EndpointDecl>[];
  listeners: Handled<ListenerDecl>[];
  /** The entities of which every test tenant has a row. */
  sampled: ReadonlySet<string>;
};

export function createModel(files: readonly SourceFile[], modules: readonly Module[]): Model {
  const model: Model = {
    modules,
    roles: [],
    entities: [],
    events: [],
    policies: [],
    endpoints: [],
    listeners: [],
    sampled: new Set(),
  };
  for (const { file, declarations } of files) {
    for (const decl of declarations) {
      const comment = sourceComment(file, decl.pos);
      switch (decl.kind) {
        case "roles":
          model.roles.push(...decl.roles.map(({ text }) => text));
          break;
        case "entity":
          model.entities.push({ decl, comment });
          break;
        case "event":
          model.events.push({ decl, comment });
          break;
        case "policy":
          model.policies.push({ decl, comment });
          break;
        case "endpoint":
          model.endpoints.push({ decl, comment, ...handlerPlace(file, decl) });
          break;
        case "listener":
          model.listeners.push({ decl, comment, ...handlerPlace(file, decl) });
          break;
      }
    }
  }
  model.sampled = new Set(creationOrder(model.entities).map(({ decl }) => decl.name.text));
  return model;
}

/** `ananke/billing/invoices.ananke` declares handlers in `src/handlers/billing/`. */
function handlerPlace(
  file: string,
  { name }: EndpointDecl | ListenerDecl,
): { module: string; path: string } {
  // The checks only let endpoints and listeners through that are in a module.
  const module = moduleOf(file) ?? "";
  return { module, path: posix.join("src/handlers", module, name.text) };
}

export function uses({ uses }: { uses: readonly { text: string }[] }, effect: string): boolean {
  return uses.some(({ text }) => text === effect);
}

/** Side effects other than the database, which an application has to provide. */
export const SERVICES = [
  ["email", "EmailSender"],
  ["http", "HttpClient"],
  ["clock", "Clock"],
] as const;

export function indent(text: string, spaces = 2): string {
  return text.replace(/^(?=.)/gm, " ".repeat(spaces));
}
