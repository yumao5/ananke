// `anankec add`: writes declarations and, for endpoints and listeners, a handler stub with a real
// business test. It plans the new files first, so that a declaration with errors changes nothing.
import { type AddOptions, UsageError } from "../arguments.ts";
import type { EndpointDecl, ListenerDecl, SourceFile, TypeNode } from "../ast.ts";
import { entityReferences } from "../checker/modules.ts";
import { BUILT_IN_ENTITIES } from "../checker/names.ts";
import { createModel, type Handled, type Model } from "../codegen/model.ts";
import { tableConst, typeName } from "../codegen/naming.ts";
import { allows } from "../codegen/policies.ts";
import { sampleObject } from "../codegen/security-tests.ts";
import {
  addModule,
  addToModule,
  CONTRACTS,
  MODULES_FILE,
  type Module,
  type ModuleKey,
  moduleOf,
  parseModules,
} from "../modules.ts";
import { analyzeProject, type Project } from "../project.ts";

/** What an `add` command would change. */
export type Plan = {
  project: Project;
  /** Paths and new contents of the changed files. */
  files: Map<string, string>;
  /** What it did besides the declaration itself. */
  notes: string[];
  /** The new declaration, to show when it has errors. */
  declaration: string;
  /** Whether a contract was changed on purpose. */
  changesContract: boolean;
};

const KINDS = ["entity", "endpoint", "listener", "module"] as const;

export function planAdd(project: Project, args: readonly string[], options: AddOptions): Plan {
  const [word = "", name, ...rest] = args;
  const kind = KINDS.find((candidate) => candidate === word);
  if (kind === undefined) {
    throw new UsageError(
      `expected \`anankec add\` with one of ${KINDS.join(", ")}, found "${word}"`,
    );
  }
  if (name === undefined) throw new UsageError(`expected a name: \`anankec add ${kind} <name>\``);
  const optionsOf: Record<(typeof KINDS)[number], string[]> = {
    entity: ["module", "global"],
    endpoint: ["module", "policy", "public", "input", "output", "errors", "uses", "emits"],
    listener: ["module", "on", "uses"],
    module: [],
  };
  const extra = Object.keys(options).find((option) => !optionsOf[kind].includes(option));
  if (extra !== undefined) throw new UsageError(`\`anankec add ${kind}\` has no option --${extra}`);

  if (kind === "module") {
    if (rest.length > 0) throw new UsageError(`unexpected argument \`${rest[0]}\``);
    if (!/^[a-z][a-z0-9_-]*$/.test(name) || name === CONTRACTS) {
      throw new UsageError(`a module needs a name in lower case, such as \`billing\``);
    }
    if (modulesOf(project).some((module) => module.name.text === name)) {
      throw new UsageError(`the module \`${name}\` already exists`);
    }
    return withFiles(project, new Map([[MODULES_FILE, addModule(project.modules, name)]]), {
      declaration: `${name}:`,
      changesContract: false,
      notes: [],
    });
  }

  const module = options.module;
  if (module === undefined) {
    throw new UsageError(`expected --module with the module that the ${kind} belongs to`);
  }
  const names = modulesOf(project).map((other) => other.name.text);
  if (!names.includes(module)) {
    throw new UsageError(
      `there is no module \`${module}\`. The modules are ${names.join(", ")}. Run \`anankec add module ${module}\` for a new one`,
    );
  }
  if (kind === "entity") return planEntity(project, module, name, rest, options);

  const declaration =
    kind === "endpoint" ? endpointText(name, rest, options) : listenerText(name, rest, options);
  const draft = withDeclaration(project, module, declaration, module);
  const { files } = analyzeProject({ ...draft.project, modules: null });
  const decl = files
    .flatMap(({ declarations }) => declarations)
    .find((other) => other.kind === kind && other.name.text === name);
  // With a syntax error there is no declaration; the caller reports it.
  if (decl?.kind !== "endpoint" && decl?.kind !== "listener") return draft;
  return withAccess(draft, module, decl);
}

function planEntity(
  project: Project,
  module: string,
  name: string,
  fields: readonly string[],
  options: AddOptions,
): Plan {
  if (fields.length === 0) {
    throw new UsageError('expected at least one field, such as "name: String"');
  }
  const scope = options.global === true ? "global" : "tenant_scoped";
  const declaration = `entity ${name} ${scope} {\n${fields.map((field) => `  ${field}\n`).join("")}}\n`;
  const draft = withDeclaration(project, CONTRACTS, declaration, "contracts");
  return withAccess({ ...draft, changesContract: true }, module, null, [["owns", name]]);
}

function endpointText(name: string, rest: readonly string[], options: AddOptions): string {
  const [method, path, ...extra] = rest;
  if (method === undefined || path === undefined) {
    throw new UsageError(
      "expected a method and a path: `anankec add endpoint <name> GET /invoices`",
    );
  }
  if (extra.length > 0) throw new UsageError(`unexpected argument \`${extra[0]}\``);
  const { policy, input, output, errors, uses, emits } = options;
  if ((policy === undefined) === (options.public !== true)) {
    throw new UsageError("expected either --policy <name> or --public");
  }
  if (output === undefined) throw new UsageError("expected --output with the type of the answer");
  const clauses = [
    policy === undefined ? "public" : `policy ${policy}`,
    ...(input === undefined ? [] : [`input { ${input} }`]),
    `output ${output}`,
    ...(errors === undefined ? [] : [`errors ${errors}`]),
    ...(uses === undefined ? [] : [`uses ${uses}`]),
    ...(emits === undefined ? [] : [`emits ${emits}`]),
  ];
  return `endpoint ${name} ${method} ${path}\n${clauses.map((clause) => `  ${clause}\n`).join("")}`;
}

function listenerText(name: string, rest: readonly string[], { on, uses }: AddOptions): string {
  if (rest.length > 0) throw new UsageError(`unexpected argument \`${rest[0]}\``);
  if (on === undefined) throw new UsageError("expected --on with the event to listen to");
  return `listener ${name} on ${on}\n${uses === undefined ? "" : `  uses ${uses}\n`}`;
}

function modulesOf({ modules }: Project): Module[] {
  return parseModules(modules ?? "modules:").modules;
}

/** Appends to the only file in a directory of ananke/, or to `<fallback>.ananke`. */
function withDeclaration(
  project: Project,
  directory: string,
  declaration: string,
  fallback: string,
): Plan {
  const existing = project.sources.filter(({ file }) => moduleOf(file) === directory);
  const [only] = existing;
  const file =
    existing.length === 1 && only !== undefined
      ? only.file
      : `ananke/${directory}/${fallback}.ananke`;
  const bytes = project.sources.find((source) => source.file === file)?.bytes;
  const before = bytes === undefined ? "" : new TextDecoder().decode(bytes).trimEnd();
  const text = before === "" ? declaration : `${before}\n\n${declaration}`;
  return withFiles(project, new Map([[file, text]]), {
    declaration,
    changesContract: false,
    notes: [],
  });
}

function withFiles(
  project: Project,
  files: Map<string, string>,
  rest: Omit<Plan, "project" | "files">,
): Plan {
  const changed = [...files].filter(([file]) => file !== MODULES_FILE);
  const sources = [
    ...project.sources.filter(({ file }) => !files.has(file)),
    ...changed.map(([file, text]) => ({ file, bytes: new TextEncoder().encode(text) })),
  ].sort((a, b) => (a.file < b.file ? -1 : 1));
  return {
    project: { sources, modules: files.get(MODULES_FILE) ?? project.modules },
    files,
    ...rest,
  };
}

const VERBS = {
  owns: "owns",
  consumes: "consumes",
  publishes: "publishes",
  subscribes: "subscribes to",
} as const satisfies Record<ModuleKey, string>;

/** Adds to the module what the declaration needs. Who runs the command asked for exactly that. */
function withAccess(
  plan: Plan,
  module: string,
  decl: EndpointDecl | ListenerDecl | null,
  given: readonly [ModuleKey, string][] = [],
): Plan {
  const types: TypeNode[] =
    decl?.kind === "endpoint" ? [...(decl.input ?? []).map(({ type }) => type), decl.output] : [];
  const needed: [ModuleKey, string][] = [
    ...given,
    ...types
      .flatMap(entityReferences)
      .filter(({ text }) => !BUILT_IN_ENTITIES.includes(text))
      .map(({ text }): [ModuleKey, string] => ["consumes", text]),
    ...(decl?.kind === "endpoint" ? decl.emits : []).map(({ text }): [ModuleKey, string] => [
      "publishes",
      text,
    ]),
    ...(decl?.kind === "listener" ? [["subscribes", decl.event.text] as const] : []).map(
      ([key, name]): [ModuleKey, string] => [key, name],
    ),
  ];
  let { modules } = plan.project;
  const notes = [...plan.notes];
  for (const [key, name] of needed) {
    const current = modulesOf({ ...plan.project, modules }).find(
      (other) => other.name.text === module,
    );
    const has = (list: ModuleKey) => current?.[list].some(({ text }) => text === name) === true;
    if (has(key) || (key === "consumes" && has("owns"))) continue;
    modules = addToModule(modules ?? "", module, key, name);
    notes.push(`${MODULES_FILE}: ${module} now ${VERBS[key]} ${name}`);
  }
  const files = new Map(plan.files);
  if (modules !== null && modules !== plan.project.modules) files.set(MODULES_FILE, modules);
  return { ...plan, files, notes, project: { ...plan.project, modules } };
}

/** The business test of a new endpoint or listener. It fails until the handler is written. */
export function firstTest(
  files: readonly SourceFile[],
  modules: readonly Module[],
  name: string,
): [path: string, text: string] | null {
  const model = createModel(files, modules);
  const handled = [...model.endpoints, ...model.listeners].find(
    ({ decl }) => decl.name.text === name,
  );
  if (handled === undefined) return null;
  const { decl } = handled;
  const body = decl.kind === "endpoint" ? endpointTest(decl, model) : listenerTest(decl, model);
  return [`${handled.path}.test.ts`, testFile(handled, body)];
}

function testFile({ decl, path }: Handled<EndpointDecl | ListenerDecl>, body: string): string {
  return `import { describe, expect, test } from "vitest";
import { createTestApp } from "${"../".repeat(path.split("/").length - 1)}generated/testing.ts";

describe("${decl.name.text}", () => {
${body}});
`;
}

function endpointTest(decl: EndpointDecl, model: Model): string {
  const policy = model.policies.find((other) => other.decl.name.text === decl.policy?.text);
  const role = model.roles.find((name) => policy !== undefined && allows(policy.decl.expr, name));
  const user = decl.public === null ? `tenant.users.${role ?? model.roles[0]}` : "null";
  const input = sampleObject(decl.input ?? [], model);
  const call = `app.call("${decl.name.text}", ${user}, ${input})`;
  const checks = [
    "the answer",
    ...(decl.uses.some(({ text }) => text === "db")
      ? ["the rows, with app.inTenant(tenant.id, (db) => ...)"]
      : []),
    ...(decl.uses.some(({ text }) => text === "email") ? ["app.services.emails"] : []),
    ...decl.errors.map(({ text }) => `the error ${text}`),
  ];
  const usesTenant = call.includes("tenant.");
  return `  test("answers a valid request", async () => {
    const app = await createTestApp();
${usesTenant ? "    const tenant = await app.createTenant();\n" : ""}    const result = await ${call};
    expect(result).toMatchObject({ status: 200 });
    // Also check:
${checks.map((check) => `    // - ${check}\n`).join("")}  });
`;
}

function listenerTest(decl: ListenerDecl, model: Model): string {
  const event = model.events.find((other) => other.decl.name.text === decl.event.text);
  const payload = sampleObject(event?.decl.fields ?? [], model);
  return `  test("handles ${decl.event.text} without an error", async () => {
    const app = await createTestApp();
    const tenant = await app.createTenant();
    await app.emit("${decl.event.text}", tenant.users.${model.roles[0]}, ${payload});
    expect(app.logged).toEqual([]);
    // Also check what it did, such as the rows or app.services.emails.
  });
`;
}

/** What to do after the command. */
export function nextSteps(kind: string, name: string, module: string | undefined): string[] {
  switch (kind) {
    case "entity":
      return [
        `Use ctx.db.${tableConst(name)} in the handlers of ${module}`,
        "A person must review the contract and ananke.lock",
      ];
    case "endpoint":
    case "listener":
      return [
        `Write src/handlers/${module}/${name}.ts; its type is ${typeName(name)}Handler`,
        `Complete src/handlers/${module}/${name}.test.ts, which fails until then`,
        "Run `pnpm verify`",
      ];
    default:
      return [`Add entities with \`anankec add entity <Name> "field: Type" --module ${name}\``];
  }
}
