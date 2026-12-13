import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("tell_accounting names the customer", async () => {
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  await app.emit("InvoicePaid", users.Owner, { invoice: rows.Invoice.id });
  const email = app.services.emails.find(({ to }) => to === "accounting@example.com");
  expect(email?.text).toContain(rows.Customer.name);
});
