import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("list_customers", () => {
  test("returns one page at a time, sorted by name", async () => {
    const { id, users, rows } = await app.createTenant();
    const names = ["Cy", "Ann", "Bob"];
    await app.inTenant(id, async (db) => {
      for (const name of names) await db.customers.insert({ name, email: `${name}@example.com` });
    });
    const list = async (input: { limit?: number; offset?: number }) =>
      (await app.call("list_customers", users.Member, input)).body;
    const page = (expected: string[]) => expected.map((name) => expect.objectContaining({ name }));
    expect(await list({ limit: 2 })).toEqual(page(["Ann", "Bob"]));
    expect(await list({ limit: 2, offset: 2 })).toEqual(page(["Cy", rows.Customer.name]));
    expect(await list({})).toHaveLength(4);
  });
});
