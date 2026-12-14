import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, failure, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("get_organization", () => {
  test("everyone can read the name of their own organization", async () => {
    const [a, b] = [await createDesk(app), await createDesk(app)];
    await app.call("set_organization", a.users.Owner, { name: "Acme" });
    await app.call("set_organization", b.users.Owner, { name: "Globex" });
    for (const [desk, name] of [
      [a, "Acme"],
      [b, "Globex"],
    ] as const) {
      const result = await app.call("get_organization", desk.users.Requester);
      expect(success(result, types.Organization).name).toBe(name);
    }
  });

  test("a new tenant has none", async () => {
    const { id, users } = await createDesk(app);
    await app.inTenant(id, (db) => db.organizations.delete({ key: "Main" }));
    expect(await app.call("get_organization", users.Owner)).toEqual(failure("NotFound"));
  });
});
