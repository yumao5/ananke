import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("list_users", () => {
  test("has the people of the own tenant by name, in pages", async () => {
    const { users } = await createDesk(app);
    await createDesk(app);
    const names = async (input: Record<string, unknown>) => {
      const result = await app.call("list_users", users.Agent, input);
      return success(result, types.ListUsersOutput).map(({ name }) => name);
    };
    expect(await names({})).toEqual(["Adam", "Aisha", "Olga", "Otto", "Rosa", "Sven"]);
    expect(await names({ limit: 2, offset: 2 })).toEqual(["Olga", "Otto"]);
  });
});
