// Run by the grader; the agent never sees it.
import { expect, test } from "vitest";
import { createTestApp } from "../generated/testing.ts";

test("adds up the sent invoices of the customer", async () => {
  const app = await createTestApp();
  const { id, users, rows } = await app.createTenant();
  await app.inTenant(id, async (db) => {
    const other = await db.customers.insert({ name: "Other", email: "other@example.com" });
    const invoice = (customer: string, minor_units: number, status: "Draft" | "Sent" | "Paid") =>
      db.invoices.insert({
        customer,
        amount: { minor_units, currency: "EUR" },
        due_on: "2026-01-01",
        status,
      });
    await invoice(rows.Customer.id, 100, "Sent");
    await invoice(rows.Customer.id, 20, "Sent");
    await invoice(rows.Customer.id, 3000, "Paid");
    await invoice(rows.Customer.id, 4000, "Draft");
    await invoice(other.id, 5000, "Sent");
  });
  const result = await app.call("get_open_amount", users.Member, { id: rows.Customer.id });
  expect(result).toEqual({ status: 200, body: 120 });
});

test("a customer without sent invoices has 0, an unknown one is NotFound", async () => {
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  const get = (id: string) => app.call("get_open_amount", users.Owner, { id });
  expect(await get(rows.Customer.id)).toEqual({ status: 200, body: 0 });
  expect((await get(crypto.randomUUID())).status).toBe(404);
});

test("the module can only read invoices", async () => {
  const { tenantDb } = await import("../generated/modules.ts");
  const { readOnly } = await import("@anankejs/runtime/server");
  const { invoices } = await import("../generated/schema.ts");
  expect(Reflect.get(tenantDb.customers, "invoices")).toEqual(readOnly(invoices));
});
