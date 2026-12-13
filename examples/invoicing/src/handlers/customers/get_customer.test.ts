import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("get_customer", () => {
  test("returns the customer", async () => {
    const { users, rows } = await app.createTenant();
    const result = await app.call("get_customer", users.Member, { id: rows.Customer.id });
    expect(result).toEqual({ status: 200, body: rows.Customer });
  });

  test("an unknown customer is not found", async () => {
    const { users } = await app.createTenant();
    const result = await app.call("get_customer", users.Member, { id: crypto.randomUUID() });
    expect(result).toMatchObject({ status: 404, body: { error: "NotFound" } });
  });
});
