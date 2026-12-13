// Builds a project with anankec, generates its migrations with drizzle-kit and runs them in PGlite.
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import * as all from "./apps/all-types/generated/schema.ts";
import * as types from "./apps/all-types/generated/types.ts";
import * as example from "./apps/invoicing/generated/schema.ts";

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
const drizzleKit = path("../node_modules/drizzle-kit/bin.cjs");
const roots: string[] = [];

function run(root: string, script: string, ...args: string[]): string {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`${script} failed:\n${result.stdout}${result.stderr}`);
  return result.stdout;
}

const buildAndGenerate = (root: string) => {
  run(root, path("../src/cli.ts"), "build");
  return run(root, drizzleKit, "generate", "--config", "generated/drizzle.config.ts");
};

/** A project with migrations. It is inside node_modules so that it can import drizzle-orm and zod. */
function createProject(fixture: string): string {
  const cache = path("../node_modules/.cache");
  mkdirSync(cache, { recursive: true });
  const root = mkdtempSync(join(cache, "ananke-"));
  roots.push(root);
  cpSync(path(`./apps/${fixture}/ananke`), join(root, "ananke"), { recursive: true });
  cpSync(path(`./apps/${fixture}/ananke.modules.yaml`), join(root, "ananke.modules.yaml"));
  buildAndGenerate(root);
  return root;
}

async function createDatabase(root: string) {
  const client = new PGlite();
  const db = drizzle(client);
  await migrate(db, { migrationsFolder: join(root, "migrations") });
  return { client, db };
}

/** The SQLSTATE and constraint of the error a query fails with. */
async function failure(query: PromiseLike<unknown>): Promise<string> {
  try {
    await query;
  } catch (error) {
    const cause = error instanceof Error && error.cause !== undefined ? error.cause : error;
    if (typeof cause === "object" && cause !== null && "code" in cause && "constraint" in cause) {
      return `${cause.code} ${cause.constraint}`;
    }
    throw error;
  }
  return "no error";
}

const FOREIGN_KEY = "23503";
const UNIQUE = "23505";
const CHECK = "23514";

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe("full example", () => {
  let client: PGlite;
  let db: Awaited<ReturnType<typeof createDatabase>>["db"];
  let tenantA = "";
  let tenantB = "";
  let customerA = "";
  let customerB = "";
  const amount = { minor_units: 1250, currency: "EUR" };

  beforeAll(async () => {
    ({ client, db } = await createDatabase(createProject("invoicing")));
    const tenants = await db.insert(example.tenants).values([{}, {}]).returning();
    [tenantA, tenantB] = [tenants[0]?.id ?? "", tenants[1]?.id ?? ""];
    const customers = await db
      .insert(example.customers)
      .values([
        { tenant_id: tenantA, name: "Ann", email: "same@example.com" },
        // Also shows that two tenants can each have a customer with the same email.
        { tenant_id: tenantB, name: "Bob", email: "same@example.com" },
      ])
      .returning();
    [customerA, customerB] = [customers[0]?.id ?? "", customers[1]?.id ?? ""];
  }, 60_000);

  test("creates the expected tables and columns", async () => {
    const { rows } = await client.query<{ column: string }>(`
      select table_name || '.' || column_name || ' ' || data_type
        || case is_nullable when 'YES' then ' null' else '' end as column
      from information_schema.columns
      where table_schema = 'public' and table_name in ('customers', 'invoices', 'plans')
      order by table_name, ordinal_position`);
    const automatic = (table: string) => [
      `${table}.created_at timestamp with time zone`,
      `${table}.updated_at timestamp with time zone`,
    ];
    expect(rows.map(({ column }) => column)).toEqual([
      "customers.id uuid",
      "customers.tenant_id uuid",
      "customers.name text",
      "customers.email text",
      ...automatic("customers"),
      "invoices.id uuid",
      "invoices.tenant_id uuid",
      "invoices.customer_id uuid",
      "invoices.amount jsonb",
      "invoices.status text",
      "invoices.note text null",
      ...automatic("invoices"),
      "plans.id uuid",
      "plans.code text",
      "plans.monthly_price jsonb",
      ...automatic("plans"),
    ]);
  });

  test("creates the tenant constraints of the spec", async () => {
    const { rows } = await client.query<{ definition: string }>(`
      select conrelid::regclass || ': ' || pg_get_constraintdef(oid) as definition
      from pg_constraint where conrelid in ('customers'::regclass, 'invoices'::regclass)`);
    expect(rows.map(({ definition }) => definition)).toEqual(
      expect.arrayContaining([
        "customers: UNIQUE (tenant_id, id)",
        "customers: UNIQUE (tenant_id, email)",
        "invoices: UNIQUE (tenant_id, id)",
        "invoices: FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id) ON DELETE RESTRICT",
      ]),
    );
  });

  test("an invoice of tenant A cannot point at a customer of tenant B", async () => {
    const insert = (customer: string) =>
      client.query(
        `insert into invoices (tenant_id, customer_id, amount) values ($1, $2, $3) returning status`,
        [tenantA, customer, amount],
      );
    expect(await failure(insert(customerB))).toBe(`${FOREIGN_KEY} invoices_customer_id_fk`);
    expect((await insert(customerA)).rows).toEqual([{ status: "Draft" }]);
  });

  test("a row cannot be moved to another tenant, or an existing reference changed to one", async () => {
    const [invoice] = await db
      .insert(example.invoices)
      .values({ tenant_id: tenantA, customer: customerA, amount })
      .returning();
    const update = (values: Partial<typeof example.invoices.$inferInsert>) =>
      db
        .update(example.invoices)
        .set(values)
        .where(eq(example.invoices.id, invoice?.id ?? ""));
    const expected = `${FOREIGN_KEY} invoices_customer_id_fk`;
    expect(await failure(update({ tenant_id: tenantB }))).toBe(expected);
    expect(await failure(update({ customer: customerB }))).toBe(expected);
  });

  test("@unique applies within a tenant, and everywhere for a global entity", async () => {
    const customer = { tenant_id: tenantA, name: "Copy", email: "same@example.com" };
    expect(await failure(db.insert(example.customers).values(customer))).toBe(
      `${UNIQUE} customers_email_unique`,
    );
    const plan = { code: "pro", monthly_price: amount };
    await db.insert(example.plans).values(plan);
    expect(await failure(db.insert(example.plans).values(plan))).toBe(
      `${UNIQUE} plans_code_unique`,
    );
  });

  test("a union column only takes its tags", async () => {
    const insert = client.query(
      "insert into invoices (tenant_id, customer_id, amount, status) values ($1, $2, $3, 'Lost')",
      [tenantA, customerA, amount],
    );
    expect(await failure(insert)).toBe(`${CHECK} invoices_status_check`);
  });

  test("a referenced row cannot be deleted", async () => {
    await db.insert(example.invoices).values({ tenant_id: tenantA, customer: customerA, amount });
    const remove = db.delete(example.customers).where(eq(example.customers.id, customerA));
    expect(await failure(remove)).toMatch(/^(23001|23503) invoices_customer_id_fk$/);
  });
});

describe("all types", () => {
  let root = "";
  let db: Awaited<ReturnType<typeof createDatabase>>["db"];
  beforeAll(async () => {
    root = createProject("all-types");
    ({ db } = await createDatabase(root));
  }, 60_000);

  test("rows read from the database match the zod schema, with the declared defaults", async () => {
    const [tenant] = await db.insert(all.tenants).values({}).returning();
    const [category] = await db.insert(all.categories).values({ code: "a" }).returning();
    const tenant_id = tenant?.id ?? "";
    const given = {
      tenant_id,
      category: category?.id ?? "",
      body: "text",
      contact: "a@example.com",
      total: { minor_units: -5, currency: "JPY" },
      details: ["1", { a: null }],
      tags: ["1", "true"],
    };
    const [order] = await db.insert(all.orders).values(given).returning();
    expect(order).toMatchObject({
      ...given,
      title: 'it\'s "new" \\ ok',
      quantity: 1,
      weight: "0.50",
      urgent: false,
      due_at: "2026-01-31T07:00:00.000Z",
      day: "2026-01-31",
      state: "Open",
      previous_state: null,
      fees: null,
      replaces: null,
    });
    expect(types.Order.parse(order)).toEqual(order);
    expect(types.Tenant.parse(tenant)).toEqual(tenant);

    const fees = [{ minor_units: 1, currency: "EUR" }];
    const [next] = await db
      .insert(all.orders)
      .values({ ...given, replaces: order?.id ?? "", fees, due_at: "2026-05-01T00:00:00+05:30" })
      .returning();
    expect(next).toMatchObject({ replaces: order?.id, fees, due_at: "2026-04-30T18:30:00.000Z" });
  });

  test("updated_at changes on update", async () => {
    const [before] = await db.insert(all.categories).values({ code: "b" }).returning();
    const old = "2020-01-01T00:00:00.000Z";
    const row = eq(all.categories.id, before?.id ?? "");
    await db.update(all.categories).set({ updated_at: old }).where(row);
    const [after] = await db.update(all.categories).set({ code: "c" }).where(row).returning();
    expect(after?.created_at).toBe(before?.created_at);
    expect(after?.updated_at).not.toBe(old);
  });

  test("users belong to one tenant and have a declared role", async () => {
    const tenants = await db.insert(all.tenants).values([{}, {}]).returning();
    const [category] = await db.insert(all.categories).values({ code: "d" }).returning();
    const [a, b] = [tenants[0]?.id ?? "", tenants[1]?.id ?? ""];
    const [user] = await db.insert(all.users).values({ tenant_id: b, role: "Owner" }).returning();
    const order = {
      tenant_id: a,
      category: category?.id ?? "",
      body: "",
      contact: "a@example.com",
      total: { minor_units: 0, currency: "EUR" },
      details: {},
      tags: [],
      approved_by_id: user?.id ?? "",
    };
    expect(await failure(db.insert(all.orders).values(order))).toBe(
      `${FOREIGN_KEY} orders_approved_by_id_fk`,
    );
    const role = db.execute(`insert into users (tenant_id, role) values ('${a}', 'Admin')`);
    expect(await failure(role)).toBe(`${CHECK} users_role_check`);
  });

  test("a later build only adds what changed", async () => {
    const migrations = () =>
      readdirSync(join(root, "migrations")).filter((f) => f.endsWith(".sql"));
    expect(buildAndGenerate(root)).toContain("No schema changes");
    expect(migrations()).toHaveLength(1);

    const file = join(root, "ananke/contracts/all-types.ananke");
    const source = readFileSync(file, "utf8");
    writeFileSync(
      file,
      source.replace("code: String @unique", "code: String @unique\n  hint: Option<Text>"),
    );
    buildAndGenerate(root);
    const [, second = ""] = migrations().sort();
    expect(readFileSync(join(root, "migrations", second), "utf8")).toBe(
      'ALTER TABLE "categories" ADD COLUMN "hint" text;',
    );
  }, 60_000);
});
