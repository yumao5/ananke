import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("list_invoices", () => {
  test("filters by status, and has the first due date first", async () => {
    const { id, users, rows } = await app.createTenant();
    const amount = { minor_units: 1250, currency: "EUR" };
    await app.inTenant(id, async (db) => {
      // Only the invoices of this test.
      await db.payments.delete({ invoice: rows.Invoice.id });
      await db.invoices.delete({ id: rows.Invoice.id });
      const common = { customer: rows.Customer.id, amount };
      await db.invoices.insert({ ...common, due_on: "2026-03-03", status: "Sent" });
      await db.invoices.insert({ ...common, due_on: "2026-03-01", status: "Sent" });
      await db.invoices.insert({ ...common, due_on: "2026-03-02", status: "Draft" });
    });
    const list = async (input: Record<string, unknown>) =>
      (await app.call("list_invoices", users.Member, input)).body;
    const due = (days: string[]) => days.map((due_on) => expect.objectContaining({ due_on }));
    expect(await list({})).toEqual(due(["2026-03-01", "2026-03-02", "2026-03-03"]));
    expect(await list({ status: "Sent" })).toEqual(due(["2026-03-01", "2026-03-03"]));
    expect(await list({ status: "Sent", limit: 1, offset: 1 })).toEqual(due(["2026-03-03"]));
    expect(await list({ status: "Paid" })).toEqual([]);
  });
});
