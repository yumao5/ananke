import { describe, expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

describe("notify_on_paid", () => {
  test("thanks the customer when an invoice is paid", async () => {
    const app = await createTestApp();
    const { users, rows } = await app.createTenant();
    await app.call("mark_paid", users.Owner, { id: rows.Invoice.id });
    expect(app.logged).toEqual([]);
    expect(app.services.emails).toMatchObject([
      { to: rows.Customer.email, subject: "Payment received" },
    ]);
  }, 60_000);
});
