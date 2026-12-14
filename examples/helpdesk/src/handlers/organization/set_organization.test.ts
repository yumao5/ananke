import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("set_organization", () => {
  test("creates the organization once, and then changes it", async () => {
    const { id, users } = await createDesk(app);
    await app.inTenant(id, (db) => db.organizations.delete({ key: "Main" }));
    for (const name of ["Acme", "Acme Inc."]) {
      const result = await app.call("set_organization", users.Owner, { name });
      expect(success(result, types.Organization).name).toBe(name);
    }
    const saved = await app.inTenant(id, (db) => db.organizations.select());
    expect(saved).toMatchObject([{ name: "Acme Inc." }]);
  });
});
