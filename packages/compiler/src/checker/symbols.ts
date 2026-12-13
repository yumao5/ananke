// Symbol table of a project, with the checks on the namespaces themselves: L003 and L013.
import type {
  Declaration,
  EndpointDecl,
  EntityDecl,
  EntityScope,
  EventDecl,
  ListenerDecl,
  Name,
  PolicyDecl,
  SourceFile,
} from "../ast.ts";
import type { Position } from "../diagnostics.ts";
import { BUILT_IN_ENTITIES, GENERICS, PRIMITIVES } from "./names.ts";

/** Reports a problem in the declaration being checked. */
export type Report = (code: string, pos: Position, message: string, fix: string) => void;
/** Gives the `Report` for one declaration; `symbol` is the declaration's name. */
export type Reporter = (file: string, symbol: string) => Report;

/** When a name is declared twice, the first declaration is the one in the table. */
export type Symbols = {
  /** Empty when there is no `roles` declaration. */
  roles: ReadonlySet<string>;
  entities: ReadonlyMap<string, EntityDecl>;
  events: ReadonlyMap<string, EventDecl>;
  policies: ReadonlyMap<string, PolicyDecl>;
};

export function buildSymbols(files: readonly SourceFile[], reporter: Reporter): Symbols {
  const roles = new Set<string>();
  const entities = new Map<string, EntityDecl>();
  const events = new Map<string, EventDecl>();
  const policies = new Map<string, PolicyDecl>();
  const handlers = new Map<string, EndpointDecl | ListenerDecl>();
  const locations = new Map<Declaration, string>();
  let firstRoles: string | null = null;

  for (const { file, declarations } of files) {
    for (const declaration of declarations) {
      const location = `${file}:${declaration.pos.line}`;
      locations.set(declaration, location);

      if (declaration.kind === "roles") {
        const report = reporter(file, "roles");
        if (firstRoles !== null) {
          report(
            "L013",
            declaration.pos,
            `\`roles\` is already declared at ${firstRoles}`,
            `Move these roles to ${firstRoles} and remove this declaration`,
          );
        }
        firstRoles ??= location;
        checkUnique(declaration.roles, "role", report);
        for (const role of declaration.roles) roles.add(role.text);
        continue;
      }

      const { name } = declaration;
      const report = reporter(file, name.text);
      const duplicate = (earlier: Declaration | undefined): boolean => {
        if (earlier === undefined) return false;
        report(
          "L003",
          name.pos,
          `The name \`${name.text}\` is already used by the ${earlier.kind} at ${locations.get(earlier)}`,
          `Rename this ${declaration.kind}, or remove it if it is a copy`,
        );
        return true;
      };

      switch (declaration.kind) {
        case "entity":
        case "event":
          if ([...PRIMITIVES, ...GENERICS, ...BUILT_IN_ENTITIES].includes(name.text)) {
            report(
              "L003",
              name.pos,
              `\`${name.text}\` is a built-in name`,
              `Rename the ${declaration.kind}, for example to \`Custom${name.text}\``,
            );
          } else if (!duplicate(entities.get(name.text) ?? events.get(name.text))) {
            if (declaration.kind === "entity") entities.set(name.text, declaration);
            else events.set(name.text, declaration);
          }
          break;
        case "policy":
          if (!duplicate(policies.get(name.text))) policies.set(name.text, declaration);
          break;
        case "endpoint":
        case "listener":
          if (!duplicate(handlers.get(name.text))) handlers.set(name.text, declaration);
          break;
      }
    }
  }

  const [firstFile] = files;
  if (firstRoles === null && firstFile !== undefined) {
    reporter(firstFile.file, "")(
      "L013",
      { line: 1, col: 1 },
      "The project has no `roles` declaration",
      "Add one to any file, for example `roles { Owner Admin Member }`",
    );
  }
  return { roles, entities, events, policies };
}

/** L003 for names repeated within one list. */
export function checkUnique(names: readonly Name[], what: string, report: Report): void {
  const seen = new Set<string>();
  for (const { text, pos } of names) {
    if (seen.has(text)) {
      report(
        "L003",
        pos,
        `The ${what} \`${text}\` is listed more than once`,
        `Remove or rename the second \`${text}\``,
      );
    }
    seen.add(text);
  }
}

/**
 * Scope of an entity, or null when it is unknown. `Tenant` and `User` hold tenant data, so they
 * count as tenant_scoped.
 */
export function scopeOf(name: string, symbols: Symbols): EntityScope | null {
  if (BUILT_IN_ENTITIES.includes(name)) return "tenant_scoped";
  return symbols.entities.get(name)?.scope ?? null;
}
