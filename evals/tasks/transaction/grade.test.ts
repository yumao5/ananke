// Run by the grader; the agent never sees it.
import { expect, test } from "vitest";
import { createTestApp } from "../generated/testing.ts";

test("creates the new customers and skips the others", async () => {
  const app = await createTestApp();
  const { id, users, rows } = await app.createTenant();
  const emails = ["ann@example.com", rows.Customer.email, "bob@example.com", "ann@example.com"];
  const result = await app.call("import_customers", users.Admin, { emails });
  expect(result).toMatchObject({
    status: 200,
    body: [
      { name: "ann", email: "ann@example.com" },
      { name: "bob", email: "bob@example.com" },
    ],
  });
  expect(result.body).toHaveLength(2);
  expect(await app.inTenant(id, (db) => db.customers.select())).toHaveLength(3);
});

test("a list with nothing new is not an error, and a Member may not import", async () => {
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  const input = { emails: [rows.Customer.email] };
  expect(await app.call("import_customers", users.Owner, input)).toEqual({ status: 200, body: [] });
  expect((await app.call("import_customers", users.Member, input)).status).toBe(403);
});
