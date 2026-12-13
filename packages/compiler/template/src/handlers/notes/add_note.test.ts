import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("add_note saves the note", async () => {
  const app = await createTestApp();
  const { id, users } = await app.createTenant();
  const result = await app.call("add_note", users.Member, { text: "Buy milk" });
  expect(result).toMatchObject({ status: 200, body: { text: "Buy milk" } });
  const saved = await app.inTenant(id, (db) => db.notes.select({ where: { text: "Buy milk" } }));
  expect(saved).toEqual([result.body]);
});
