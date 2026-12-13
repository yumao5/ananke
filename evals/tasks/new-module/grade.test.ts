// Run by the grader; the agent never sees it.
import { expect, test } from "vitest";
import { createTestApp } from "../generated/testing.ts";

test("a project is created active, and closed once", async () => {
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  const input = { name: "Website", customer: rows.Customer.id };
  const created = await app.call("create_project", users.Admin, input);
  expect(created).toMatchObject({ status: 200, body: { ...input, status: "Active" } });

  const { id } = rows.Project;
  expect(await app.call("close_project", users.Owner, { id })).toMatchObject({
    status: 200,
    body: { id, status: "Closed" },
  });
  expect(await app.call("close_project", users.Owner, { id })).toMatchObject({
    status: 409,
    body: { error: "AlreadyClosed" },
  });
});

test("unknown ids are NotFound, and a Member may do neither", async () => {
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  const id = crypto.randomUUID();
  const missing = { status: 404, body: { error: "NotFound" } };
  const input = { name: "Website", customer: id };
  expect(await app.call("create_project", users.Owner, input)).toMatchObject(missing);
  expect(await app.call("close_project", users.Owner, { id })).toMatchObject(missing);
  const valid = { name: "Website", customer: rows.Customer.id };
  expect((await app.call("create_project", users.Member, valid)).status).toBe(403);
  const own = { id: rows.Project.id };
  expect((await app.call("close_project", users.Member, own)).status).toBe(403);
});
