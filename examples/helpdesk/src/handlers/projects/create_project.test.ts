import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, failure, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("create_project", () => {
  test("creates a project", async () => {
    const { users } = await createDesk(app);
    const result = await app.call("create_project", users.Admin, { name: "App", key: "APP" });
    expect(success(result, types.Project)).toMatchObject({ name: "App", key: "APP" });
  });

  test("a key is used once", async () => {
    const { users } = await createDesk(app);
    const result = await app.call("create_project", users.Admin, { name: "Web 2", key: "WEB" });
    expect(result).toEqual(failure("KeyTaken"));
  });

  test.each(["", "A", "web", "WEB-1", "ABCDEFGHIJK"])("%j is not a key", async (key) => {
    const { users } = await createDesk(app);
    const result = await app.call("create_project", users.Admin, { name: "App", key });
    expect(result).toEqual(failure("InvalidKey"));
  });
});
