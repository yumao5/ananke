import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("get_invoice returns the invoice", async () => {
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  const result = await app.call("get_invoice", users.Member, { id: rows.Invoice.id });
  expect(result).toEqual({ status: 200, body: rows.Invoice });
});
