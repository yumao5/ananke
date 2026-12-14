import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, failure, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("change_role", () => {
  test("changes the user and the copy in the profile", async () => {
    const { id, users } = await createDesk(app);
    const input = { id: users.Agent.userId, role: "Admin" };
    const profile = success(await app.call("change_role", users.Owner, input), types.Profile);
    expect(profile).toMatchObject({ person: users.Agent.userId, role: "Admin" });
    const user = await app.inTenant(id, (db) => db.users.get(users.Agent.userId));
    expect(user?.role).toBe("Admin");
  });

  test("the last owner stays an owner", async () => {
    const { users } = await createDesk(app);
    const demote = (id: string) => app.call("change_role", users.Owner, { id, role: "Agent" });
    expect(await demote(users.Owner.userId)).toEqual(failure("LastOwner"));
    await app.call("change_role", users.Owner, { id: users.Admin.userId, role: "Owner" });
    success(await demote(users.Admin.userId), types.Profile);
    expect(await demote(users.Owner.userId)).toEqual(failure("LastOwner"));
  });

  test("an unknown user, one of another tenant and the one for jobs are not found", async () => {
    const [a, b] = [await createDesk(app), await createDesk(app)];
    for (const id of [crypto.randomUUID(), b.users.Agent.userId, a.users.System.userId]) {
      const result = await app.call("change_role", a.users.Owner, { id, role: "Owner" });
      expect(result).toEqual(failure("NotFound"));
    }
  });
});
