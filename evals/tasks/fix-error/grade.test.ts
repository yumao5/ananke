// Run by the grader; the agent never sees it.
import { expect, test } from "vitest";
import { createTestApp } from "../generated/testing.ts";

test("returns sent invoices that were due before today", async () => {
  const app = await createTestApp();
  app.services.clock.now = () => new Date("2026-05-10T15:00:00.000Z");
  const { id, users, rows } = await app.createTenant();
  await app.inTenant(id, async (db) => {
    const common = { customer: rows.Customer.id, amount: { minor_units: 1, currency: "EUR" } };
    await db.invoices.insert({ ...common, due_on: "2026-05-09", status: "Sent" });
    await db.invoices.insert({ ...common, due_on: "2026-05-01", status: "Sent" });
    await db.invoices.insert({ ...common, due_on: "2026-05-10", status: "Sent" });
    await db.invoices.insert({ ...common, due_on: "2026-05-02", status: "Paid" });
    await db.invoices.insert({ ...common, due_on: "2026-05-03", status: "Draft" });
  });
  const { status, body } = await app.call("list_overdue", users.Admin);
  expect(status).toBe(200);
  expect(body).toMatchObject([{ due_on: "2026-05-01" }, { due_on: "2026-05-09" }]);
  expect(body).toHaveLength(2);
});

test("only for Owners and Admins", async () => {
  const app = await createTestApp();
  const { users } = await app.createTenant();
  expect((await app.call("list_overdue", null)).status).toBe(401);
  expect((await app.call("list_overdue", users.Member)).status).toBe(403);
  expect((await app.call("list_overdue", users.Owner)).status).toBe(200);
});
