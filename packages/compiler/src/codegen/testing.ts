// Generates testing.ts: an application on a test database, with tenants that have sample rows.
import type { EntityDecl } from "../ast.ts";
import { type Declared, indent, type Model } from "./model.ts";
import { tableConst, typeName } from "./naming.ts";
import { creationOrder, sampleOf } from "./samples.ts";
import { GENERATED_HEADER } from "./source.ts";

export function generateTesting({ roles, entities, events }: Model): string {
  const ordered = creationOrder(entities);
  const globals = ordered.filter(({ decl }) => decl.scope === "global");
  const owned = ordered.filter(({ decl }) => decl.scope === "tenant_scoped");
  const tenantTables = entities
    .filter(({ decl }) => decl.scope === "tenant_scoped")
    .map(({ decl }) => tableConst(decl.name.text));
  const globalTables = entities
    .filter(({ decl }) => decl.scope === "global")
    .map(({ decl }) => `${tableConst(decl.name.text)}: schema.${tableConst(decl.name.text)}`);
  const isGlobal = (name: string) => globals.some(({ decl }) => decl.name.text === name);

  const globalRows = createRows(globals, () => null);
  const tenantRows = createRows(owned, (name) => {
    if (name === "Tenant") return "id";
    if (name === "User") return `users.${roles[0]}.userId`;
    return isGlobal(name) ? `globalRows.${typeName(name)}.id` : null;
  });

  return `${GENERATED_HEADER}
// For tests only: createTestApp gives a database, tenants with sample rows, and calls to endpoints.
import type { ScopedDb } from "@anankejs/runtime";
import {
  createDevAuth,
  createEventBus,
  type Identity,
  type Logger,
  runInScope,
} from "@anankejs/runtime/server";
import {
  createTestDatabase,
  createTestRequest,
  createTestServices,
  single,
} from "@anankejs/runtime/testing";
import type { Handlers } from "./context.ts";
import type { Events } from "./events.ts";
import type { Role } from "./policies.ts";
import { createApp, endpoints } from "./routes.ts";
import * as schema from "./schema.ts";

export type TestApp = Awaited<ReturnType<typeof createTestApp>>;
export type TestTenant = Awaited<ReturnType<TestApp["createTenant"]>>;

// Unlike a module, tests can write every table.
const globalTables = {${globalTables.length === 0 ? "" : ` ${globalTables.join(", ")} `}};
const allTables = { ${["tenants", "users", ...tenantTables].map((table) => `${table}: schema.${table}`).join(", ")}${globalTables.length === 0 ? "" : ", ...globalTables"} };
type Db = ScopedDb<typeof allTables>;

/** Every row of a tenant that \`db\` can see. */
export async function readRows(db: Db) {
  const orderBy = { id: "asc" } as const;
  return {
${["users", ...tenantTables].map((table) => `    ${table}: await db.${table}.select({ orderBy }),\n`).join("")}  };
}

export async function createTestApp() {
  const database = await createTestDatabase(schema);
  const roles: Role[] = [${roles.map((role) => `"${role}"`).join(", ")}];
  const auth = createDevAuth({ secret: crypto.randomUUID(), roles });
  const services = createTestServices();
  const logged: { message: string; details: Record<string, unknown> }[] = [];
  const logger: Logger = { error: (message, details) => logged.push({ message, details }) };

  /** The application with its own event bus, so that each call has only its own listeners. */
  const start = (overrides: Partial<Handlers>) => {
    const bus = createEventBus<Events>(logger);
    return { bus, app: createApp({ database, auth, bus, logger, ...services }, overrides) };
  };

  const inTenant = <R>(id: string, work: (db: Db) => Promise<R>): Promise<R> => {
    const actor = { tenantId: id, actorId: id };
    const bus = createEventBus<Events>(logger);
    return runInScope({ database, tables: allTables, actor, bus }, ({ db }) => work(db));
  };

  let n = 0;
${
  globals.length === 0
    ? ""
    : `  const globalRows = await runInScope(
    { database, tables: globalTables, actor: null, bus: createEventBus<Events>(logger) },
    async ({ db }) => {
${indent(globalRows, 6)}    },
  );
`
}
  return {
    /** The fake side effects; \`services.emails\` lists what was sent. */
    services,
    /** Unexpected errors of endpoints and listeners. */
    logged,

    /** A tenant with a user for every role and one row of every entity. */
    async createTenant() {
      n += 1;
      const { id } = single(await database.insert(schema.tenants).values({}).returning());
      return inTenant(id, async (db) => {
        const createUser = async (role: Role): Promise<Identity<Role>> => ({
          tenantId: id,
          userId: (await db.users.insert({ role })).id,
          role,
        });
        const users = {
${roles.map((role) => `          ${role}: await createUser("${role}"),\n`).join("")}        };
        const createRows = async () => {
${indent(tenantRows, 10)}        };
        return { id, users, rows: { ${globals.length === 0 ? "" : "...globalRows, "}...(await createRows()) } };
      });
    },

    /** Works with the rows of a tenant directly, to prepare or to check a test. */
    inTenant,

    /** Calls an endpoint as a user, or without signing in, and waits for the listeners. */
    async call(
      name: keyof typeof endpoints,
      user: Identity<Role> | null,
      input: Record<string, unknown> = {},
      overrides: Partial<Handlers> = {},
    ): Promise<{ status: number; body: unknown }> {
      const { app, bus } = start(overrides);
      const token = user === null ? null : await auth.sign(user);
      const response = await app.request(createTestRequest(endpoints[name], input, token));
      const body: unknown = await response.json();
      await bus.idle();
      return { status: response.status, body };
    },
${
  events.length === 0
    ? ""
    : `
    /** Emits an event as if from a request of this user, and waits for the listeners. */
    async emit<E extends keyof Events>(
      event: E,
      user: Identity<Role>,
      payload: Events[E],
      overrides: Partial<Handlers> = {},
    ): Promise<void> {
      const { bus } = start(overrides);
      const actor = { tenantId: user.tenantId, actorId: user.userId };
      await runInScope({ database, tables: {}, actor, bus }, async ({ emit }) => {
        emit(event, payload);
      });
      await bus.idle();
    },
`
}  };
}
`;
}

/** Statements that insert one row of each entity and return them by entity. */
function createRows(
  entities: readonly Declared<EntityDecl>[],
  /** The id of a row that exists before these, or null when there is none. */
  earlierId: (entity: string) => string | null,
): string {
  const created = new Set<string>();
  const statements = entities.map(({ decl, comment }) => {
    const name = decl.name.text;
    const values = decl.fields.flatMap((field) => {
      if (field.attributes.some(({ kind }) => kind === "default")) return [];
      const value = sampleOf(field.type, field.name.text, "n", (target) =>
        created.has(target) ? `${rowName(target)}.id` : earlierId(target),
      );
      return value === null ? [] : [`  ${field.name.text}: ${value},\n`];
    });
    created.add(name);
    const argument = values.length === 0 ? "{}" : `{\n${values.join("")}}`;
    return `${comment}\nconst ${rowName(name)} = await db.${tableConst(name)}.insert(${argument});\n`;
  });
  const rows = entities.map(
    ({ decl }) => `${typeName(decl.name.text)}: ${rowName(decl.name.text)}`,
  );
  return `${statements.join("")}return ${rows.length === 0 ? "{}" : `{ ${rows.join(", ")} }`};\n`;
}

/** The suffix keeps names such as \`Promise\` from hiding a global. */
function rowName(entity: string): string {
  const name = typeName(entity);
  return `${name.charAt(0).toLowerCase()}${name.slice(1)}Row`;
}
