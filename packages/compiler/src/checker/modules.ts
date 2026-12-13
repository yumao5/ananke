// Checks on ananke.modules.yaml and on who uses what: L060 to L063. Runs after the other checks, so
// that every name in a declaration exists.
import type { Declaration, EntityDecl, Name, SourceFile, TypeNode } from "../ast.ts";
import { compareDiagnostics, type Diagnostic } from "../diagnostics.ts";
import {
  CONTRACTS,
  MODULE_KEYS,
  MODULES_FILE,
  type Module,
  moduleOf,
  parseModules,
} from "../modules.ts";
import { BUILT_IN_ENTITIES, PRIMITIVES, replaceFix } from "./names.ts";
import { checkUnique, type Reporter } from "./symbols.ts";

/** `text` is the content of ananke.modules.yaml, or null when it does not exist. */
export function checkModules(
  files: readonly SourceFile[],
  text: string | null,
): { modules: Module[]; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const reporter: Reporter =
    (file, symbol) =>
    (code, { line, col }, message, fix) => {
      diagnostics.push({ code, severity: "error", file, line, col, symbol, message, fix });
    };
  const { modules, problems } = parseModules(text ?? "modules:");
  for (const { pos, message, fix } of problems)
    reporter(MODULES_FILE, "")("L001", pos, message, fix);
  // A line that could not be read may be the one that is missing below.
  if (problems.length > 0) return { modules, diagnostics };

  const declarations = files.flatMap(({ file, declarations }) =>
    declarations.map((decl) => ({ file, decl })),
  );
  checkPlaces(declarations, reporter);
  const entities = declarations.flatMap(({ file, decl }) =>
    decl.kind === "entity" ? [{ file, decl }] : [],
  );
  const [firstEntity] = entities;
  if (text === null && firstEntity !== undefined) {
    reporter(firstEntity.file, firstEntity.decl.name.text)(
      "L062",
      firstEntity.decl.name.pos,
      `No module owns \`${firstEntity.decl.name.text}\`, because the project has no ${MODULES_FILE}`,
      `Create ${MODULES_FILE} next to ananke/:\n${firstModules(files, entities)}`,
    );
  } else {
    checkLists(modules, declarations, reporter);
    checkOwners(modules, entities, reporter);
    checkUse(modules, declarations, reporter);
  }
  return { modules, diagnostics: diagnostics.sort(compareDiagnostics) };
}

type Located<T> = { file: string; decl: T };

/** L063: contracts are in ananke/contracts/, everything that implements them in ananke/<module>/. */
function checkPlaces(declarations: readonly Located<Declaration>[], reporter: Reporter): void {
  for (const { file, decl } of declarations) {
    const module = moduleOf(file);
    switch (decl.kind) {
      case "policy":
        break;
      case "roles":
      case "entity":
      case "event": {
        if (module === CONTRACTS) break;
        const name = decl.kind === "roles" ? "roles" : decl.name.text;
        reporter(file, name)(
          "L063",
          decl.pos,
          `\`${name}\` is declared outside ananke/${CONTRACTS}/, where changes to it are not locked`,
          `Move the declaration to a file in ananke/${CONTRACTS}/`,
        );
        break;
      }
      case "endpoint":
      case "listener":
        if (module !== null && module !== CONTRACTS) break;
        reporter(file, decl.name.text)(
          "L063",
          decl.pos,
          `The ${decl.kind} \`${decl.name.text}\` is not in the directory of a module`,
          `Move the declaration to ananke/<module>/, for example ananke/billing/${file.split("/").at(-1)}`,
        );
    }
  }
}

/** Names in the file that are repeated or do not exist. */
function checkLists(
  modules: readonly Module[],
  declarations: readonly Located<Declaration>[],
  reporter: Reporter,
): void {
  const namesOf = (kind: "entity" | "event") =>
    declarations.flatMap(({ decl }) => (decl.kind === kind ? [decl.name.text] : []));
  const entities = [...namesOf("entity"), ...BUILT_IN_ENTITIES];
  const events = namesOf("event");

  checkUnique(
    modules.map(({ name }) => name),
    "module",
    reporter(MODULES_FILE, ""),
  );
  for (const module of modules) {
    const report = reporter(MODULES_FILE, module.name.text);
    if (module.name.text === CONTRACTS) {
      report(
        "L003",
        module.name.pos,
        `\`${CONTRACTS}\` is the directory for entities and events, not a module`,
        "Rename the module and its directory",
      );
    }
    for (const key of MODULE_KEYS) {
      const isEntity = key === "owns" || key === "consumes";
      const known = isEntity ? entities : events;
      checkUnique(module[key], isEntity ? "entity" : "event", report);
      for (const { text, pos } of module[key]) {
        if (known.includes(text)) continue;
        report(
          isEntity ? "L002" : "L030",
          pos,
          `The ${isEntity ? "entity" : "event"} \`${text}\` is not declared`,
          replaceFix(text, known, `Declare it in ananke/${CONTRACTS}/, or remove \`${text}\``),
        );
      }
    }
  }
}

/** L062 */
function checkOwners(
  modules: readonly Module[],
  entities: readonly Located<EntityDecl>[],
  reporter: Reporter,
): void {
  const owners = new Map<string, string>();
  for (const { name, owns } of modules) {
    const report = reporter(MODULES_FILE, name.text);
    for (const { text, pos } of owns) {
      if (text === "Tenant") {
        report(
          "L062",
          pos,
          "`Tenant` cannot be owned, because tenants are created outside the application's handlers",
          "Remove `Tenant`; every module can read its own tenant",
        );
        continue;
      }
      const owner = owners.get(text);
      if (owner !== undefined && owner !== name.text) {
        report(
          "L062",
          pos,
          `\`${text}\` is already owned by the module \`${owner}\``,
          `Remove it from \`owns\`, and add it to \`consumes\` of \`${name.text}\` if it reads ${text} rows`,
        );
      }
      if (owner === undefined) owners.set(text, name.text);
    }
  }
  for (const { file, decl } of entities) {
    const { text, pos } = decl.name;
    if (owners.has(text)) continue;
    const [first] = modules;
    reporter(file, text)(
      "L062",
      pos,
      `No module owns \`${text}\``,
      first === undefined
        ? `Add a module that owns it to ${MODULES_FILE}:\n  ${text.toLowerCase()}:\n    owns: [${text}]`
        : `Add it to \`owns\` of the module that changes ${text} rows in ${MODULES_FILE}, for example under \`${first.name.text}\`: \`${listWith("owns", first.owns, text)}\``,
    );
  }
}

/** L060 and L061 */
function checkUse(
  modules: readonly Module[],
  declarations: readonly Located<Declaration>[],
  reporter: Reporter,
): void {
  for (const { file, decl } of declarations) {
    if (decl.kind !== "endpoint" && decl.kind !== "listener") continue;
    const moduleName = moduleOf(file);
    // L063 already says that these belong in a module.
    if (moduleName === null || moduleName === CONTRACTS) continue;
    const module = modules.find(({ name }) => name.text === moduleName);
    const report = reporter(file, decl.name.text);
    const addTo = (key: (typeof MODULE_KEYS)[number], name: string) =>
      module === undefined
        ? `Add the module to ${MODULES_FILE}:\n  ${moduleName}:\n    ${key}: [${name}]`
        : `Write \`${listWith(key, module[key], name)}\` under \`${moduleName}\` in ${MODULES_FILE}`;

    if (decl.kind === "listener") {
      const { text, pos } = decl.event;
      if (module?.subscribes.some((event) => event.text === text) !== true) {
        report(
          "L061",
          pos,
          `The module \`${moduleName}\` does not subscribe to \`${text}\``,
          addTo("subscribes", text),
        );
      }
      continue;
    }

    const allowed = new Set([
      ...BUILT_IN_ENTITIES,
      ...[...(module?.owns ?? []), ...(module?.consumes ?? [])].map(({ text }) => text),
    ]);
    const types = [...(decl.input ?? []).map(({ type }) => type), decl.output];
    for (const { text, pos } of types.flatMap(entityReferences)) {
      if (allowed.has(text)) continue;
      allowed.add(text);
      report(
        "L060",
        pos,
        `The module \`${moduleName}\` neither owns nor consumes \`${text}\``,
        addTo("consumes", text),
      );
    }
    for (const { text, pos } of decl.emits) {
      if (module?.publishes.some((event) => event.text === text) === true) continue;
      report(
        "L061",
        pos,
        `The module \`${moduleName}\` does not publish \`${text}\``,
        addTo("publishes", text),
      );
    }
  }
}

/** The entities in a type, as a whole or as `Id<E>`. The types are valid, so other names are built in. */
export function entityReferences(type: TypeNode): Name[] {
  if (type.kind === "union") return [];
  if (type.arg !== null) {
    if (type.name === "Id" && type.arg.kind === "ref") {
      return [{ text: type.arg.name, pos: type.arg.pos }];
    }
    return entityReferences(type.arg);
  }
  return PRIMITIVES.includes(type.name) ? [] : [{ text: type.name, pos: type.pos }];
}

/** `owns: [Invoice, Payment]` */
function listWith(key: string, names: readonly Name[], added: string): string {
  return `${key}: [${[...names.map(({ text }) => text), added].join(", ")}]`;
}

/** A complete file for a project without one: the first module owns everything. */
function firstModules(
  files: readonly SourceFile[],
  entities: readonly Located<EntityDecl>[],
): string {
  const names = files.map(({ file }) => moduleOf(file));
  const module = names.find((name) => name !== null && name !== CONTRACTS) ?? "main";
  return `modules:\n  ${module}:\n    owns: [${entities.map(({ decl }) => decl.name.text).join(", ")}]`;
}
