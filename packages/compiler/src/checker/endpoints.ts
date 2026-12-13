// Checks on endpoints and listeners: L020-L023, L025-L028, L030 and L031.
import type { EndpointDecl, Field, ListenerDecl, Name, SourceFile } from "../ast.ts";
import { tableName } from "../codegen/naming.ts";
import { listNames, MAX_LISTED, replaceFix, SIDE_EFFECTS } from "./names.ts";
import { checkUnique, type Report, type Reporter, type Symbols } from "./symbols.ts";
import { checkType, tenantReferences, typeText } from "./types.ts";

export function checkEndpoint(endpoint: EndpointDecl, symbols: Symbols, report: Report): void {
  const { policy, input, output, emits } = endpoint;
  const fields = input ?? [];
  checkUnique(
    fields.map(({ name }) => name),
    "field",
    report,
  );
  checkUnique(endpoint.path.params, "path parameter", report);
  checkUnique(endpoint.errors, "error", report);
  checkUnique(emits, "event", report);

  checkAccess(endpoint, symbols, report);
  const validInputs = new Set(
    fields.filter(({ type }) => checkType(type, symbols, report, "payload")),
  );
  checkType(output, symbols, report, "output");
  checkPathParams(endpoint, validInputs, symbols, report);
  checkEffects(endpoint.uses, report);
  for (const event of emits) checkEventName(event, symbols, report);

  // With both `public` and a policy, L025 decides first which one stays.
  if (endpoint.public === null || policy !== null) return;
  for (const type of [...fields.map((field) => field.type), output]) {
    for (const reference of tenantReferences(type, symbols)) {
      report(
        "L026",
        reference.pos,
        `Public endpoint cannot reference \`${reference.text}\`, which belongs to a tenant`,
        `Replace \`public\` with ${policyChoices(symbols)}`,
      );
    }
  }
  const [firstEvent] = emits;
  if (firstEvent !== undefined) {
    report(
      "L031",
      firstEvent.pos,
      "Public endpoint cannot emit events, because it has no tenant to put in the event",
      `Remove the \`emits\` clause, or replace \`public\` with ${policyChoices(symbols)}`,
    );
  }
}

export function checkListener(listener: ListenerDecl, symbols: Symbols, report: Report): void {
  checkEventName(listener.event, symbols, report);
  checkEffects(listener.uses, report);
}

/** L023, across all files. */
export function checkRoutes(files: readonly SourceFile[], reporter: Reporter): void {
  const routes = new Map<string, string>();
  for (const { file, declarations } of files) {
    for (const declaration of declarations) {
      if (declaration.kind !== "endpoint") continue;
      const { method, path, name } = declaration;
      const route = `${method} ${path.text.replace(/:[^/]+/g, ":")}`;
      const earlier = routes.get(route);
      if (earlier === undefined) {
        routes.set(route, `\`${name.text}\` at ${file}:${declaration.pos.line}`);
      } else {
        reporter(file, name.text)(
          "L023",
          path.pos,
          `\`${method} ${path.text}\` is already handled by ${earlier}`,
          "Change the method or the path, or remove one of the two endpoints",
        );
      }
    }
  }
}

function checkAccess(endpoint: EndpointDecl, symbols: Symbols, report: Report): void {
  const { name, policy } = endpoint;
  if (policy === null && endpoint.public === null) {
    report(
      "L020",
      name.pos,
      `Endpoint \`${name.text}\` does not say who may call it`,
      `Add ${policyChoices(symbols)} on the line after the path, or \`public\` if anyone may call it without signing in`,
    );
  }
  if (policy !== null && endpoint.public !== null) {
    report(
      "L025",
      endpoint.public,
      `Endpoint \`${name.text}\` has both \`public\` and \`policy ${policy.text}\``,
      `Remove \`public\` to keep the endpoint protected by \`policy ${policy.text}\``,
    );
  }
  if (policy !== null && !symbols.policies.has(policy.text)) {
    const names = [...symbols.policies.keys()].slice(0, MAX_LISTED);
    const declare = `declare \`policy ${policy.text} = user.role in [...]\``;
    report(
      "L021",
      policy.pos,
      `The policy \`${policy.text}\` is not declared`,
      replaceFix(
        policy.text,
        symbols.policies.keys(),
        names.length === 0 ? `D${declare.slice(1)}` : `Use ${listNames(names)}, or ${declare}`,
      ),
    );
  }
}

/** The declared policies, as clauses to choose from. */
function policyChoices({ policies }: Symbols): string {
  const names = [...policies.keys()].slice(0, MAX_LISTED).map((name) => `policy ${name}`);
  return names.length === 0 ? "a `policy` clause" : listNames(names);
}

function checkPathParams(
  { path, input }: EndpointDecl,
  validInputs: ReadonlySet<Field>,
  symbols: Symbols,
  report: Report,
): void {
  const fields = input ?? [];
  const seen = new Set<string>();
  for (const { text, pos } of path.params) {
    if (seen.has(text)) continue;
    seen.add(text);
    const field = fields.find(({ name }) => name.text === text);
    const guess = guessParamType(path.text, text, symbols);
    if (field === undefined) {
      const all = [
        `${text}: ${guess}`,
        ...fields.map((f) => `${f.name.text}: ${typeText(f.type)}`),
      ];
      report(
        "L022",
        pos,
        `The path parameter \`${text}\` is missing from \`input\``,
        `Write \`input { ${all.join(", ")} }\``,
      );
      continue;
    }
    const { type } = field;
    const allowed = type.kind === "ref" && ["Id", "Int", "String"].includes(type.name);
    if (!allowed && validInputs.has(field)) {
      report(
        "L028",
        type.pos,
        `The path parameter \`${text}\` cannot have the type \`${typeText(type)}\``,
        `Use \`Id<Entity>\`, \`Int\` or \`String\`, for example \`${text}: ${guess}\``,
      );
    }
  }
}

/** `Id<Invoice>` for `/invoices/:id`, otherwise `String`. */
function guessParamType(path: string, param: string, symbols: Symbols): string {
  const segments = path.split("/");
  const previous = segments[segments.indexOf(`:${param}`) - 1] ?? "";
  const table = previous.replaceAll("-", "_");
  const entity = [...symbols.entities.keys()].find((name) => tableName(name) === table);
  return entity === undefined ? "String" : `Id<${entity}>`;
}

function checkEffects(uses: readonly Name[], report: Report): void {
  checkUnique(uses, "side effect", report);
  for (const { text, pos } of uses) {
    if (SIDE_EFFECTS.includes(text)) continue;
    report(
      "L027",
      pos,
      `Unknown side effect \`${text}\``,
      replaceFix(text, SIDE_EFFECTS, `Use ${listNames(SIDE_EFFECTS)}, or remove \`${text}\``),
    );
  }
}

function checkEventName({ text, pos }: Name, { events }: Symbols, report: Report): void {
  if (events.has(text)) return;
  report(
    "L030",
    pos,
    `The event \`${text}\` is not declared`,
    replaceFix(text, events.keys(), `Declare \`event ${text} { ... }\`, or use a declared event`),
  );
}
