import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("create_project starts an active project", async () => {
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  const input = { name: "Website", customer: rows.Customer.id };
  const result = await app.call("create_project", users.Owner, input);
  expect(result).toMatchObject({ status: 200, body: { ...input, status: "Active" } });
});
