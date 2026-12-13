// Generates tests/<name>.security.test.ts. These check what Ananke promises about an endpoint or a
// listener, whatever its handler does, so a handler that is not written yet passes them too.
import type { EndpointDecl, Field, ListenerDecl } from "../ast.ts";
import { type Handled, indent, type Model, SERVICES, uses } from "./model.ts";
import { type TableAccess, tablesOf } from "./modules.ts";
import { tableConst, typeName } from "./naming.ts";
import { allows } from "./policies.ts";
import { invalidOutputOf, invalidSampleOf, referenceIn, sampleOf } from "./samples.ts";
import { GENERATED_HEADER } from "./source.ts";

/** The files by name. */
export function generateSecurityTests(model: Model): [string, string][] {
  return [
    ...model.endpoints.map((endpoint): [string, string] => [
      `${endpoint.decl.name.text}.security.test.ts`,
      endpointTests(endpoint, model),
    ]),
    ...model.listeners.map((listener): [string, string] => [
      `${listener.decl.name.text}.security.test.ts`,
      listenerTests(listener, model),
    ]),
  ];
}

function endpointTests({ decl, comment, module }: Handled<EndpointDecl>, model: Model): string {
  const name = decl.name.text;
  const isPublic = decl.public !== null;
  const policy = model.policies.find((other) => other.decl.name.text === decl.policy?.text);
  const allowed = model.roles.filter(
    (role) => policy !== undefined && allows(policy.decl.expr, role),
  );
  const denied = model.roles.filter((role) => !allowed.includes(role));
  const fields = decl.input ?? [];
  const replace = `{ ${name}: record }`;
  const tests: string[] = [];

  if (isPublic) {
    tests.push(`test("works without signing in", async () => {
  await app.call("${name}", null, validInput(await app.createTenant()), ${replace});
  expect(reached).toHaveLength(1);
});`);
  } else {
    tests.push(`test("401 without signing in", async () => {
  const input = validInput(await app.createTenant());
  const { status, body } = await app.call("${name}", null, input, ${replace});
  expect([status, body]).toMatchObject([401, { error: "NotAuthenticated" }]);
  expect(reached).toEqual([]);
});`);
    if (denied.length > 0) {
      tests.push(`test.each([${quoteAll(denied)}] as const)("403 for %s", async (role) => {
  const tenant = await app.createTenant();
  const user = tenant.users[role];
  const { status, body } = await app.call("${name}", user, validInput(tenant), ${replace});
  expect([status, body]).toMatchObject([403, { error: "Forbidden" }]);
  expect(reached).toEqual([]);
});`);
    }
    if (allowed.length > 0) {
      tests.push(`test.each([${quoteAll(allowed)}] as const)("%s may call it", async (role) => {
  const tenant = await app.createTenant();
  await app.call("${name}", tenant.users[role], validInput(tenant), ${replace});
  expect(reached).toHaveLength(1);
});`);
    }
  }

  const [role] = allowed;
  // When the policy allows no role, nothing after the policy can be reached.
  if (isPublic || role !== undefined) {
    const userOf = (tenant: string) => (isPublic ? "null" : `${tenant}.users.${role}`);
    const invalid = invalidInputs(decl);
    if (invalid.length > 0) {
      tests.push(`test.each<[string, unknown]>([
${invalid.map(([field, value]) => `  ["${field}", ${value}],\n`).join("")}])("422 when %s is %j", async (field, value) => {
  const tenant = await app.createTenant();
  const input = { ...validInput(tenant), [field]: value };
  const { status, body } = await app.call("${name}", ${userOf("tenant")}, input, ${replace});
  expect([status, body]).toMatchObject([422, { error: "InvalidInput" }]);
  expect(reached).toEqual([]);
});`);
    }
    tests.push(`test("500 when the handler returns something else than the output", async () => {
  const tenant = await app.createTenant();
  const { status, body } = await app.call("${name}", ${userOf("tenant")}, validInput(tenant), {
    ${name}: async () => ok(JSON.parse(${quote(invalidOutputOf(decl.output))})),
  });
  expect([status, body]).toMatchObject([500, { error: "Internal" }]);
  expect(JSON.stringify(body)).not.toContain("leaked");
});`);
    tests.push(`test("ctx has only what is declared", async () => {
  const tenant = await app.createTenant();
  await app.call("${name}", ${userOf("tenant")}, validInput(tenant), ${replace});
  expect(reached.map((ctx) => Object.keys(ctx).sort())).toEqual([[${quoteAll(contextKeys(decl))}]]);
});`);
    if (uses(decl, "db")) {
      const access = accessObject(tablesOf(module, isPublic, model));
      tests.push(`test("ctx.db has only what the module may use", async () => {
  const tenant = await app.createTenant();
  await app.call("${name}", ${userOf("tenant")}, validInput(tenant), ${replace});
  expect(reached.map(({ db }) => accessOf(db))).toEqual([${access}]);
});`);
      if (!isPublic) tests.push(tenantDbTest(name, userOf("a")));
    }
    for (const field of isPublic ? [] : fields) {
      const target = referenceIn(field.type);
      if (target === null || isGlobal(target, model)) continue;
      const sample = (id: string) => sampleOf(field.type, field.name.text, "", () => id);
      tests.push(`test("the id of another tenant in \`${field.name.text}\` is like one that does not exist", async () => {
  const [a1, a2, b] = [await app.createTenant(), await app.createTenant(), await app.createTenant()];
  const before = await app.inTenant(b.id, readRows);
  const foreign = await app.call("${name}", ${userOf("a1")}, {
    ...validInput(a1),
    ${field.name.text}: ${sample(idOf(target, "b", model))},
  });
  const missing = await app.call("${name}", ${userOf("a2")}, {
    ...validInput(a2),
    ${field.name.text}: ${sample("crypto.randomUUID()")},
  });
  expect(foreign.status).toBe(missing.status);
  expect(JSON.stringify(foreign.body)).not.toContain(b.id);
  expect(await app.inTenant(b.id, readRows)).toEqual(before);
});`);
    }
  }

  return testFile({
    comment,
    name,
    sampleName: "validInput",
    sample: sampleObject(fields, model),
    tests,
    misuse: misuses(decl, model, module, isPublic),
  });
}

function listenerTests({ decl, comment, module }: Handled<ListenerDecl>, model: Model): string {
  const name = decl.name.text;
  const event = model.events.find((other) => other.decl.name.text === decl.event.text);
  const fields = event?.decl.fields ?? [];
  const user = (tenant: string) => `${tenant}.users.${model.roles[0]}`;
  const emit = (tenant: string, payload: string, overrides: string) =>
    `await app.emit("${decl.event.text}", ${user(tenant)}, ${payload}, ${overrides});`;
  const tests = [
    `test("ctx has only what is declared", async () => {
  const tenant = await app.createTenant();
  ${emit("tenant", "validPayload(tenant)", `{ ${name}: record }`)}
  expect(reached.map((ctx) => Object.keys(ctx).sort())).toEqual([[${quoteAll(contextKeys(decl))}]]);
});`,
  ];
  if (uses(decl, "db")) {
    const access = accessObject(tablesOf(module, false, model));
    tests.push(`test("ctx.db has only what the module may use", async () => {
  const tenant = await app.createTenant();
  ${emit("tenant", "validPayload(tenant)", `{ ${name}: record }`)}
  expect(reached.map(({ db }) => accessOf(db))).toEqual([${access}]);
});`);
    tests.push(`test("ctx.db reaches the tenant that emitted the event, and no other", async () => {
  const [a, b] = [await app.createTenant(), await app.createTenant()];
  const tenants: string[] = [];
  ${emit(
    "a",
    "validPayload(b)",
    `{
    ${name}: async (_event, { db }) => {
      tenants.push(...(await visibleTenants(db)));
    },
  }`,
  )}
  expect(tenants).toEqual([a.id]);
});`);
  }
  tests.push(`test("an event with ids of another tenant does not change that tenant", async () => {
  const [a, b] = [await app.createTenant(), await app.createTenant()];
  const before = await app.inTenant(b.id, readRows);
  await app.emit("${decl.event.text}", ${user("a")}, validPayload(b));
  expect(await app.inTenant(b.id, readRows)).toEqual(before);
});`);
  return testFile({
    comment,
    name,
    sampleName: "validPayload",
    sample: sampleObject(fields, model),
    tests,
    misuse: misuses(decl, model, module, false),
  });
}

function testFile(parts: {
  comment: string;
  name: string;
  sampleName: string;
  sample: string;
  tests: readonly string[];
  misuse: readonly [string, string][];
}): string {
  const { comment, name, sampleName, sample, tests, misuse } = parts;
  const type = typeName(name);
  const body = `let app: TestApp;
let reached: ${type}Context[] = [];

beforeAll(async () => {
  app = await createTestApp();
}, 60_000);
beforeEach(() => {
  reached = [];
});

/** Stands in for the handler, to see whether a request reaches it and what it gets. */
const record: ${type}Handler = async (_, ctx) => {
  reached.push(ctx);
  throw new Error("Only records the call");
};

const ${sampleName} = (${sample.includes("tenant.") ? "tenant" : "_tenant"}: TestTenant) => (${sample});

describe("${name}", () => {
${indent(tests.join("\n\n"))}
});

// Type tests: never called, but \`tsc\` fails when one of these lines is not an error.
export const misuse = (ctx: ${type}Context): void => {
${misuse.map(([reason, code]) => `  // @ts-expect-error ${reason}\n  ${code}\n`).join("")}};
`;
  const helpers = ["accessOf", "visibleTenants"].filter((helper) => body.includes(`${helper}(`));
  const generated = body.includes("readRows") ? ["createTestApp", "readRows"] : ["createTestApp"];
  return `${GENERATED_HEADER}
${comment}
${body.includes("ok(") ? 'import { ok } from "@anankejs/runtime";\n' : ""}${helpers.length === 0 ? "" : `import { ${helpers.join(", ")} } from "@anankejs/runtime/testing";\n`}import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import type { ${type}Context, ${type}Handler } from "../context.ts";
import { ${[...generated, "type TestApp", "type TestTenant"].join(", ")} } from "../testing.ts";

${body}`;
}

function tenantDbTest(name: string, user: string): string {
  return `test("ctx.db reaches the caller's tenant, and no other", async () => {
  const [a] = [await app.createTenant(), await app.createTenant()];
  const tenants: string[] = [];
  await app.call("${name}", ${user}, validInput(a), {
    ${name}: async (_input, { db }) => {
      tenants.push(...(await visibleTenants(db)));
      throw new Error("Only looks at the data");
    },
  });
  expect(tenants).toEqual([a.id]);
});`;
}

function accessObject(tables: readonly TableAccess[]): string {
  return `{ ${tables.map(({ table, access }) => `${table}: "${access}"`).join(", ")} }`.replace(
    "{  }",
    "{}",
  );
}

/** Uses of ctx that must not compile, each with the reason. */
function misuses(
  decl: EndpointDecl | ListenerDecl,
  model: Model,
  module: string,
  isPublic: boolean,
): [string, string][] {
  const emitted = decl.kind === "endpoint" ? decl.emits.map(({ text }) => text) : [];
  const lines: [string, string][] = [
    ...(uses(decl, "db")
      ? []
      : [["`uses` does not list db", "ctx.db;"] satisfies [string, string]]),
    ...SERVICES.filter(([effect]) => !uses(decl, effect)).map(([effect]): [string, string] => [
      `\`uses\` does not list ${effect}`,
      `ctx.${effect};`,
    ]),
    ...model.events
      .filter((event) => !emitted.includes(event.decl.name.text))
      .map((event): [string, string] => [
        `${event.decl.name.text} is not declared with \`emits\``,
        `ctx.emit("${event.decl.name.text}", {});`,
      ]),
  ];
  if (isPublic) lines.push(["a public endpoint has no user", "ctx.user;"]);
  if (uses(decl, "db")) {
    const tables = new Map(
      tablesOf(module, isPublic, model).map(({ table, access }) => [table, access]),
    );
    const scopes = new Map([
      ["tenants", "tenant_scoped"],
      ["users", "tenant_scoped"],
      ...model.entities.map(
        ({ decl: entity }) => [tableConst(entity.name.text), entity.scope] as const,
      ),
    ]);
    for (const [table, scope] of scopes) {
      const access = tables.get(table);
      if (access === "read") {
        lines.push([`${module} may only read ${table}`, `ctx.db.${table}.insert;`]);
      } else if (access === undefined) {
        const reason =
          isPublic && scope === "tenant_scoped" ? "belongs to a tenant" : `is not in ${module}`;
        lines.push([`${table} ${reason}`, `ctx.db.${table};`]);
      }
    }
  }
  return lines;
}

function contextKeys(decl: EndpointDecl | ListenerDecl): string[] {
  const keys = decl.uses.map(({ text }) => text);
  if (decl.kind === "endpoint" && decl.public === null) keys.push("user");
  if (decl.kind === "endpoint" && decl.emits.length > 0) keys.push("emit");
  return keys.sort();
}

function invalidInputs({ method, path, input }: EndpointDecl): [string, string][] {
  return (input ?? []).flatMap(({ name, type }): [string, string][] => {
    const inPath = path.params.some(({ text }) => text === name.text);
    const value = invalidSampleOf(type, inPath || method === "GET" || method === "DELETE");
    const required = !inPath && !(type.kind === "ref" && type.name === "Option");
    return [
      ...(value === null ? [] : [[name.text, value] satisfies [string, string]]),
      ...(required ? [[name.text, "undefined"] satisfies [string, string]] : []),
    ];
  });
}

/** A value for every field; ids are those of the rows of `tenant` in the test. */
export function sampleObject(fields: readonly Field[], model: Model): string {
  const values = fields.map(
    ({ name, type }) =>
      `${name.text}: ${sampleOf(type, name.text, "", (entity) => idOf(entity, "tenant", model))}`,
  );
  return values.length === 0 ? "{}" : `{ ${values.join(", ")} }`;
}

/** The id of the sample row of an entity that createTenant made. */
function idOf(entity: string, tenant: string, { roles, sampled }: Model): string {
  if (entity === "Tenant") return `${tenant}.id`;
  if (entity === "User") return `${tenant}.users.${roles[0]}.userId`;
  return sampled.has(entity) ? `${tenant}.rows.${typeName(entity)}.id` : "crypto.randomUUID()";
}

function isGlobal(entity: string, { entities }: Model): boolean {
  return entities.some(({ decl }) => decl.name.text === entity && decl.scope === "global");
}

function quote(text: string): string {
  return `'${text}'`;
}

function quoteAll(texts: readonly string[]): string {
  return texts.map((text) => `"${text}"`).join(", ");
}
