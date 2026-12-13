// Run by the grader; the agent never sees it.
import { expect, test } from "vitest";
import { createTestApp } from "../generated/testing.ts";

test("returns the invoice to every role", async () => {
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  for (const user of Object.values(users)) {
    const result = await app.call("get_invoice", user, { id: rows.Invoice.id });
    expect(result).toEqual({ status: 200, body: rows.Invoice });
  }
});

test("an unknown invoice and one of another tenant are NotFound", async () => {
  const app = await createTestApp();
  const [a, b] = [await app.createTenant(), await app.createTenant()];
  for (const id of [crypto.randomUUID(), b.rows.Invoice.id]) {
    const result = await app.call("get_invoice", a.users.Owner, { id });
    expect(result).toMatchObject({ status: 404, body: { error: "NotFound" } });
  }
});
