import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, failure, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("add_user", () => {
  const ana = { name: "Ana", email: "ana@example.com", role: "Agent" };

  test("adds a user and a profile with the same role", async () => {
    const { id, users } = await createDesk(app);
    const profile = success(await app.call("add_user", users.Admin, ana), types.Profile);
    expect(profile).toMatchObject(ana);
    const user = await app.inTenant(id, (db) => db.users.get(profile.person));
    expect(user?.role).toBe("Agent");
  });

  test("an email address is used once in a tenant, and can be used in another", async () => {
    const [a, b] = [await createDesk(app), await createDesk(app)];
    success(await app.call("add_user", a.users.Admin, ana), types.Profile);
    const count = () => app.inTenant(a.id, async (db) => (await db.users.select()).length);
    const before = await count();
    expect(await app.call("add_user", a.users.Admin, ana)).toEqual(failure("EmailTaken"));
    // No user without a profile is left behind.
    expect(await count()).toBe(before);
    success(await app.call("add_user", b.users.Admin, ana), types.Profile);
  });

  test("only an owner adds owners and admins", async () => {
    const { users } = await createDesk(app);
    for (const role of ["Owner", "Admin"]) {
      const input = { name: role, email: `${role}@example.com`, role };
      expect(await app.call("add_user", users.Admin, input)).toEqual(failure("RoleNotAllowed"));
      success(await app.call("add_user", users.Owner, input), types.Profile);
    }
  });
});
