import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("list_notes returns the notes of the tenant, newest first", async () => {
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  // Another tenant, whose notes must not be in the list.
  await app.createTenant();
  const added = await app.call("add_note", users.Owner, { text: "Buy milk" });
  const result = await app.call("list_notes", users.Member);
  expect(result).toEqual({ status: 200, body: [added.body, rows.Note] });
});
