import { describe, expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

describe("mark_paid", () => {
  test("marks the invoice as paid and emits InvoicePaid", async () => {
    const app = await createTestApp();
    const { id: tenantId, users, rows } = await app.createTenant();
    const { id, amount } = rows.Invoice;
    const events: unknown[] = [];
    const result = await app.call(
      "mark_paid",
      users.Owner,
      { id },
      {
        notify_on_paid: async (event) => {
          events.push(event);
        },
      },
    );
    expect(result).toMatchObject({ status: 200, body: { id, status: "Paid" } });
    expect(events).toMatchObject([
      { tenantId, actorId: users.Owner.userId, payload: { invoice: id, amount } },
    ]);
  }, 60_000);
});
