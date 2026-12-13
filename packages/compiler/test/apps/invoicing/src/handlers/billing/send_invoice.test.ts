import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
}, 60_000);

describe("send_invoice", () => {
  test("emails the customer once and marks the invoice as sent", async () => {
    const { users, rows } = await app.createTenant();
    const { id } = rows.Invoice;
    const first = await app.call("send_invoice", users.Admin, { id });
    expect(first).toMatchObject({ status: 200, body: { id, status: "Sent" } });
    const second = await app.call("send_invoice", users.Admin, { id });
    expect(second).toMatchObject({ status: 409, body: { error: "AlreadySent" } });
    const emails = app.services.emails.filter(({ to }) => to === rows.Customer.email);
    expect(emails.map(({ subject }) => subject)).toEqual(["Your invoice"]);
  });

  test("an unknown invoice is not found", async () => {
    const { users } = await app.createTenant();
    const result = await app.call("send_invoice", users.Admin, { id: crypto.randomUUID() });
    expect(result).toMatchObject({ status: 404, body: { error: "NotFound" } });
  });
});
