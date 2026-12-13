import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("import_customers skips customers that exist", async () => {
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  const emails = [rows.Customer.email, "ann@example.com"];
  const result = await app.call("import_customers", users.Owner, { emails });
  expect(result).toMatchObject({ status: 200, body: [{ name: "ann" }] });
  expect(result.body).toHaveLength(1);
});
