import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("list_projects", () => {
  test("has the projects of the own tenant by name, in pages", async () => {
    const { users } = await createDesk(app);
    await createDesk(app);
    await app.call("create_project", users.Owner, { name: "App", key: "APP" });
    const names = async (input: Record<string, unknown>) => {
      const result = await app.call("list_projects", users.Requester, input);
      return success(result, types.ListProjectsOutput).map(({ name }) => name);
    };
    expect(await names({})).toEqual(["App", "Website"]);
    expect(await names({ limit: 1, offset: 1 })).toEqual(["Website"]);
  });
});
