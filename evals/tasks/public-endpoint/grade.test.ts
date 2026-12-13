// Run by the grader; the agent never sees it.
import { expect, test } from "vitest";
import { createTestApp } from "../generated/testing.ts";

test("visitors see the plans, sorted by code", async () => {
  const app = await createTestApp();
  const { id, rows } = await app.createTenant();
  const monthly_price = { minor_units: 900, currency: "EUR" };
  await app.inTenant(id, async (db) => {
    await db.plans.insert({ code: "zz", monthly_price });
    await db.plans.insert({ code: "aa", monthly_price });
  });
  const { status, body } = await app.call("list_plans", null);
  expect(status).toBe(200);
  expect(body).toMatchObject([{ code: "aa", monthly_price }, rows.Plan, { code: "zz" }]);
});
