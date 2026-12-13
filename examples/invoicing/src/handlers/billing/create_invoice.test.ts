import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("create_invoice", () => {
  const amount = { minor_units: 1250, currency: "EUR" };
  const due_on = "2026-03-31";

  test("creates a draft", async () => {
    const { users, rows } = await app.createTenant();
    const input = { customer: rows.Customer.id, amount, due_on };
    const result = await app.call("create_invoice", users.Admin, input);
    expect(result).toMatchObject({ status: 200, body: { ...input, status: "Draft", note: null } });
  });

  test("the customer must exist in this tenant", async () => {
    const [a, b] = [await app.createTenant(), await app.createTenant()];
    for (const customer of [b.rows.Customer.id, crypto.randomUUID()]) {
      const result = await app.call("create_invoice", a.users.Owner, { customer, amount, due_on });
      expect(result).toMatchObject({ status: 404, body: { error: "NotFound" } });
    }
  });

  test.each([
    [0, "EUR"],
    [-1, "EUR"],
    [1250, "JPY"],
    [1250, "KWD"],
  ])("%i %s cannot be invoiced", async (minor_units, currency) => {
    const { users, rows } = await app.createTenant();
    const input = { customer: rows.Customer.id, amount: { minor_units, currency }, due_on };
    expect(await app.call("create_invoice", users.Owner, input)).toMatchObject({
      status: 409,
      body: { error: "InvalidAmount" },
    });
  });
});
