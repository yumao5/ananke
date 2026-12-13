import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("get_open_amount counts an invoice while it is sent", async () => {
  const app = await createTestApp();
  const { id, users, rows } = await app.createTenant();
  const get = async () =>
    (await app.call("get_open_amount", users.Member, { id: rows.Customer.id })).body;
  expect(await get()).toBe(0);
  await app.inTenant(id, (db) => db.invoices.update({ id: rows.Invoice.id }, { status: "Sent" }));
  expect(await get()).toBe(rows.Invoice.amount.minor_units);
});
