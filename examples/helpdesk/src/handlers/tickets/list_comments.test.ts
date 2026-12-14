import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, failure, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("list_comments", () => {
  test("a requester does not see the internal ones", async () => {
    const { users, openTicket } = await createDesk(app);
    const { id } = await openTicket();
    await app.call("add_comment", users.Agent, { id, body: "One" });
    await app.call("add_comment", users.Agent, { id, body: "Two", visibility: "Internal" });
    await app.call("add_comment", users.Requester, { id, body: "Three" });
    const bodies = async (user: typeof users.Agent, input: Record<string, unknown> = {}) => {
      const result = await app.call("list_comments", user, { id, ...input });
      return success(result, types.ListCommentsOutput).map(({ body }) => body);
    };
    expect(await bodies(users.Agent)).toEqual(["One", "Two", "Three"]);
    expect(await bodies(users.Requester)).toEqual(["One", "Three"]);
    expect(await bodies(users.Requester, { limit: 1, offset: 1 })).toEqual(["Three"]);
    expect(await app.call("list_comments", users.stranger, { id })).toEqual(failure("NotFound"));
  });
});
