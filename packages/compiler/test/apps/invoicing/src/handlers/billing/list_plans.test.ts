import { describe, expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

describe("list_plans", () => {
  test("lists the plans without signing in", async () => {
    const app = await createTestApp();
    const { rows } = await app.createTenant();
    expect(await app.call("list_plans", null)).toEqual({ status: 200, body: [rows.Plan] });
  }, 60_000);
});
