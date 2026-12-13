import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("close_project closes a project once", async () => {
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  const close = () => app.call("close_project", users.Owner, { id: rows.Project.id });
  expect(await close()).toMatchObject({ status: 200, body: { status: "Closed" } });
  expect(await close()).toMatchObject({ status: 409, body: { error: "AlreadyClosed" } });
});
