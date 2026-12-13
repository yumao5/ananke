// A PGlite database with the tables that anankec generates for the full example.
import { PGlite } from "@electric-sql/pglite";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../../compiler/test/apps/invoicing/generated/schema.ts";
import type { InvoicePaid } from "../../compiler/test/apps/invoicing/generated/types.ts";
import { type Actor, createEventBus, type Logger, runInScope, type Scope } from "../src/server.ts";

export const { customers, invoices, plans, tenants, users } = schema;
export const tables = { customers, invoices, plans, tenants, users };
export type Events = { InvoicePaid: InvoicePaid; Ping: { n: number } };
export type TestScope = Scope<typeof tables, Events>;
export const amount = { minor_units: 1250, currency: "EUR" };

export async function createTestApp() {
  const client = new PGlite();
  const database = drizzle(client);
  const statements = await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema));
  for (const statement of statements) await client.exec(statement);

  const logged: { message: string; details: Record<string, unknown> }[] = [];
  const logger: Logger = { error: (message, details) => logged.push({ message, details }) };
  const bus = createEventBus<Events>(logger);
  const run = <R>(actor: Actor, work: (scope: TestScope) => Promise<R>): Promise<R> =>
    runInScope({ database, tables, actor, bus }, work);

  /** A tenant with one user, one customer and one draft invoice. */
  const createTenant = async () => {
    const [tenant] = await database.insert(tenants).values({}).returning();
    const tenantId = tenant?.id ?? "";
    const [user] = await database
      .insert(users)
      .values({ tenant_id: tenantId, role: "Owner" })
      .returning();
    const actor: Actor = { tenantId, actorId: user?.id ?? "" };
    const { customer, invoice } = await run(actor, async ({ db }) => {
      const customer = await db.customers.insert({ name: "Ann", email: "ann@example.com" });
      const invoice = await db.invoices.insert({ customer: customer.id, amount });
      return { customer, invoice };
    });
    return { tenantId, actor, customer, invoice, userId: user?.id ?? "" };
  };

  /** Everything in the tenant tables, read without any scope, to show that nothing changed. */
  const snapshot = async (tenantId: string) => {
    const read = async (table: string) =>
      (await client.query(`select * from ${table} where tenant_id = $1 order by id`, [tenantId]))
        .rows;
    return {
      customers: await read("customers"),
      invoices: await read("invoices"),
      users: await read("users"),
    };
  };

  return { client, database, bus, logged, run, createTenant, snapshot };
}
