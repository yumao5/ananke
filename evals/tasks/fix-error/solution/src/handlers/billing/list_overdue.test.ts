import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("list_overdue leaves out invoices that are due today", async () => {
  const app = await createTestApp();
  const { id, users, rows } = await app.createTenant();
  await app.inTenant(id, (db) => db.invoices.update({ id: rows.Invoice.id }, { status: "Sent" }));
  const listAt = async (time: string) => {
    app.services.clock.now = () => new Date(time);
    return (await app.call("list_overdue", users.Owner)).body;
  };
  expect(await listAt(`${rows.Invoice.due_on}T23:00:00.000Z`)).toEqual([]);
  expect(await listAt("2100-01-01T00:00:00.000Z")).toMatchObject([{ id: rows.Invoice.id }]);
});
