import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("record_payment", () => {
  /** A tenant with a sent invoice of 10.00 EUR. */
  const setUp = async () => {
    const tenant = await app.createTenant();
    const { id } = await app.inTenant(tenant.id, (db) =>
      db.invoices.insert({
        customer: tenant.rows.Customer.id,
        amount: { minor_units: 1000, currency: "EUR" },
        due_on: "2026-03-31",
        status: "Sent",
      }),
    );
    return {
      id,
      tenant,
      pay: (minor_units: number, currency = "EUR") =>
        app.call("record_payment", tenant.users.Admin, { id, amount: { minor_units, currency } }),
      payments: async () => {
        const rows = await app.inTenant(tenant.id, (db) =>
          db.payments.select({ where: { invoice: id }, orderBy: { created_at: "asc" } }),
        );
        return rows.map(({ amount }) => amount.minor_units);
      },
      receipts: () =>
        app.services.emails.filter(({ to }) => to === tenant.rows.Customer.email).length,
    };
  };

  test("an invoice is paid when the payments cover it, and only then is there a receipt", async () => {
    const { pay, payments, receipts } = await setUp();
    expect(await pay(400)).toMatchObject({ status: 200, body: { status: "Sent" } });
    expect(receipts()).toBe(0);
    expect(await pay(600)).toMatchObject({ status: 200, body: { status: "Paid" } });
    expect(receipts()).toBe(1);
    expect(await payments()).toEqual([400, 600]);
  });

  test("paying more than what is left saves nothing", async () => {
    const { pay, payments, receipts } = await setUp();
    await pay(400);
    expect(await pay(601)).toMatchObject({ status: 409, body: { error: "InvalidAmount" } });
    expect(await payments()).toEqual([400]);
    expect(receipts()).toBe(0);
  });

  test.each([
    [0, "EUR"],
    [-100, "EUR"],
    [1000, "USD"],
  ])("%i %s is not a valid payment", async (minor_units, currency) => {
    const { pay, payments } = await setUp();
    expect(await pay(minor_units, currency)).toMatchObject({
      status: 409,
      body: { error: "InvalidAmount" },
    });
    expect(await payments()).toEqual([]);
  });

  test("a draft and a paid invoice take no payments, and an unknown one is not found", async () => {
    const { tenant, pay, payments } = await setUp();
    await pay(1000);
    expect(await pay(1)).toMatchObject({ status: 409, body: { error: "NotPayable" } });
    expect(await payments()).toEqual([1000]);

    const amount = { minor_units: 1, currency: "EUR" };
    const call = (id: string) => app.call("record_payment", tenant.users.Owner, { id, amount });
    expect(await call(tenant.rows.Invoice.id)).toMatchObject({ body: { error: "NotPayable" } });
    expect(await call(crypto.randomUUID())).toMatchObject({ status: 404 });
  });
});
