// Run by the grader; the agent never sees it.
import { expect, test } from "vitest";
import { createTestApp } from "../generated/testing.ts";

test("only Owners send invoices", async () => {
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  const send = (user: typeof users.Owner | null) =>
    app.call("send_invoice", user, { id: rows.Invoice.id });
  expect((await send(null)).status).toBe(401);
  expect((await send(users.Member)).status).toBe(403);
  expect((await send(users.Admin)).status).toBe(403);
  expect((await send(users.Owner)).status).toBe(200);
});

test("Admins still create invoices and record payments", async () => {
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  const amount = { minor_units: 100, currency: "EUR" };
  const input = { customer: rows.Customer.id, amount, due_on: "2026-01-31" };
  expect((await app.call("create_invoice", users.Admin, input)).status).toBe(200);
  expect((await app.call("create_invoice", users.Member, input)).status).toBe(403);
  // Past the policy: a draft cannot be paid.
  const payment = { id: rows.Invoice.id, amount };
  expect(await app.call("record_payment", users.Admin, payment)).toMatchObject({
    status: 409,
    body: { error: "NotPayable" },
  });
});
