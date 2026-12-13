import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("create_customer", () => {
  test("saves the customer", async () => {
    const { id, users } = await app.createTenant();
    const input = { name: "Ann", email: "ann@example.com" };
    const result = await app.call("create_customer", users.Admin, input);
    expect(result).toMatchObject({ status: 200, body: input });
    const where = { email: input.email };
    expect(await app.inTenant(id, (db) => db.customers.select({ where }))).toEqual([result.body]);
  });

  test("refuses an email that the tenant already has, but not one of another tenant", async () => {
    const [a, b] = [await app.createTenant(), await app.createTenant()];
    const input = { name: "Copy", email: a.rows.Customer.email };
    expect(await app.call("create_customer", a.users.Owner, input)).toMatchObject({
      status: 409,
      body: { error: "EmailTaken" },
    });
    expect((await app.call("create_customer", b.users.Owner, input)).status).toBe(200);
  });
});
