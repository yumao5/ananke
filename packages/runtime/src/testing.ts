// Helpers for the generated tests and for business tests.
import { PGlite } from "@electric-sql/pglite";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { drizzle } from "drizzle-orm/pglite";
import type { EndpointDefinition } from "./http.ts";
import type { Database } from "./scoped-db.ts";
import type { EmailMessage, Services } from "./services.ts";

/** The empty database of each schema. Loading it is several times faster than creating it. */
const templates = new WeakMap<object, Blob>();

/** A database that is not closed keeps its memory, about 200 MB, also when nothing refers to it. */
const open = new Set<PGlite>();

/**
 * Closes every test database of this process. Not needed when each test file has a process of its
 * own, which is how Vitest runs them unless told otherwise.
 */
export async function closeTestDatabases(): Promise<void> {
  const databases = [...open];
  open.clear();
  await Promise.all(databases.map((database) => database.close()));
}

/** An in-process PostgreSQL database with the tables of the schema, and no rows. */
export async function createTestDatabase(schema: Record<string, unknown>): Promise<Database> {
  const template = templates.get(schema);
  const client = await PGlite.create(template === undefined ? {} : { loadDataDir: template });
  open.add(client);
  if (template !== undefined) return drizzle(client);
  const statements = await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema));
  for (const statement of statements) await client.exec(statement);
  templates.set(schema, await client.dumpDataDir("none"));
  return drizzle(client);
}

/** Side effects that stay inside the test. */
export function createTestServices(): Services & { emails: EmailMessage[] } {
  const emails: EmailMessage[] = [];
  return {
    /** Every email sent so far. */
    emails,
    email: {
      async send(message) {
        emails.push(message);
      },
    },
    http: {
      async fetch(url) {
        throw new Error(`No response for ${url} in tests: replace app.services.http.fetch`);
      },
    },
    clock: { now: () => new Date("2026-01-31T12:00:00.000Z") },
  };
}

/** The request that gives an endpoint this input: the counterpart of readInput in http.ts. */
export function createTestRequest(
  { method, path }: Pick<EndpointDefinition, "method" | "path">,
  input: Record<string, unknown>,
  token: string | null,
): Request {
  const rest = new Map(Object.entries(input).filter(([, value]) => value !== undefined));
  const url = new URL("http://localhost");
  url.pathname = path.replace(/:([a-z][a-z0-9_]*)/g, (_, name: string) => {
    const value = rest.get(name);
    rest.delete(name);
    return encodeURIComponent(toText(value));
  });
  const headers = new Headers(token === null ? {} : { authorization: `Bearer ${token}` });
  if (method === "GET" || method === "DELETE") {
    for (const [name, value] of rest) {
      if (value !== null) url.searchParams.set(name, toText(value));
    }
    return new Request(url, { method, headers });
  }
  headers.set("content-type", "application/json");
  return new Request(url, { method, headers, body: JSON.stringify(Object.fromEntries(rest)) });
}

function toText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** The only element, for queries that must return one row. */
export function single<T>(rows: readonly T[]): T {
  const [row] = rows;
  if (row === undefined || rows.length > 1) throw new Error(`Expected 1 row, got ${rows.length}`);
  return row;
}

type AnyDb = Record<
  string,
  { select(): Promise<{ id: string; tenant_id?: string }[]> } | ((work: never) => Promise<unknown>)
>;

/** The ids of all tenants of which `db` can see rows. */
export async function visibleTenants(db: AnyDb): Promise<string[]> {
  const tenants = new Set<string>();
  for (const [name, table] of Object.entries(db)) {
    if (typeof table === "function") continue;
    for (const row of await table.select()) {
      if (name === "tenants") tenants.add(row.id);
      // Rows of global entities have no tenant.
      else if (row.tenant_id !== undefined) tenants.add(row.tenant_id);
    }
  }
  return [...tenants];
}

/** Whether `db` can only read each of its tables, or also write it. */
export function accessOf(db: AnyDb): Record<string, "read" | "write"> {
  return Object.fromEntries(
    Object.entries(db).flatMap(([name, table]) =>
      typeof table === "function" ? [] : [[name, "insert" in table ? "write" : "read"] as const],
    ),
  );
}
