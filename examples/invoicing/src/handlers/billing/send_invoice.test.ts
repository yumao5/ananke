import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("send_invoice", () => {
  test("emails the customer once and marks the invoice as sent", async () => {
    const { id: tenant, users, rows } = await app.createTenant();
    const { id } = await app.inTenant(tenant, (db) =>
      db.invoices.insert({
        customer: rows.Customer.id,
        amount: { minor_units: 1250, currency: "EUR" },
        due_on: "2026-03-31",
      }),
    );
    const first = await app.call("send_invoice", users.Admin, { id });
    expect(first).toMatchObject({ status: 200, body: { id, status: "Sent" } });
    const second = await app.call("send_invoice", users.Admin, { id });
    expect(second).toMatchObject({ status: 409, body: { error: "AlreadySent" } });
    expect(app.services.emails.filter(({ to }) => to === rows.Customer.email)).toEqual([
      {
        to: rows.Customer.email,
        subject: "Invoice of 12.50 EUR",
        text: `Dear ${rows.Customer.name}, please pay 12.50 EUR by 2026-03-31.`,
      },
    ]);
  });

  test("stays a draft when the email cannot be sent", async () => {
    const broken = await createTestApp();
    broken.services.email.send = async () => {
      throw new Error("No connection to the mail server");
    };
    const { id: tenant, users, rows } = await broken.createTenant();
    const { id } = rows.Invoice;
    expect((await broken.call("send_invoice", users.Owner, { id })).status).toBe(500);
    const invoice = await broken.inTenant(tenant, (db) => db.invoices.get(id));
    expect(invoice?.status).toBe("Draft");
  });

  test("an unknown invoice is not found", async () => {
    const { users } = await app.createTenant();
    const result = await app.call("send_invoice", users.Admin, { id: crypto.randomUUID() });
    expect(result).toMatchObject({ status: 404, body: { error: "NotFound" } });
  });
});
