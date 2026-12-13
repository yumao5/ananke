import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("send_receipt", () => {
  test("thanks the customer of the invoice", async () => {
    const { users, rows } = await app.createTenant();
    const { Customer, Invoice } = rows;
    await app.emit("InvoicePaid", users.Owner, { invoice: Invoice.id });
    expect(app.logged).toEqual([]);
    const receipts = app.services.emails.filter(({ to }) => to === Customer.email);
    expect(receipts).toMatchObject([{ subject: "Payment received" }]);
  });

  test("sends nothing when the invoice no longer exists", async () => {
    const { users } = await app.createTenant();
    const before = app.services.emails.length;
    await app.emit("InvoicePaid", users.Owner, { invoice: crypto.randomUUID() });
    expect(app.logged).toEqual([]);
    expect(app.services.emails).toHaveLength(before);
  });
});
