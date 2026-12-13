// Run by the grader; the agent never sees it.
import { expect, test } from "vitest";
import { createTestApp } from "../generated/testing.ts";

test("accounting gets one email with the name of the customer", async () => {
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  await app.emit("InvoicePaid", users.Owner, { invoice: rows.Invoice.id });
  expect(app.logged).toEqual([]);
  const emails = app.services.emails.filter(({ to }) => to === "accounting@example.com");
  expect(emails).toEqual([
    {
      to: "accounting@example.com",
      subject: "Invoice paid",
      text: expect.stringContaining(rows.Customer.name),
    },
  ]);
  expect(app.services.emails.map(({ to }) => to)).toContain(rows.Customer.email);
});

test("nothing is sent for an invoice that does not exist", async () => {
  const app = await createTestApp();
  const { users } = await app.createTenant();
  await app.emit("InvoicePaid", users.Owner, { invoice: crypto.randomUUID() });
  expect(app.logged).toEqual([]);
  expect(app.services.emails).toEqual([]);
});
