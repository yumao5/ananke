import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("list_notifications", () => {
  test("everyone has their own, the latest first", async () => {
    const { users, openTicket } = await createDesk(app);
    const [one, two] = [await openTicket(), await openTicket()];
    for (const { id } of [one, two]) {
      await app.call("assign_ticket", users.Admin, { id, assignee: users.Agent.userId });
    }
    const list = async (user: typeof users.Agent, input: Record<string, unknown> = {}) => {
      const result = await app.call("list_notifications", user, input);
      return success(result, types.ListNotificationsOutput);
    };
    const [latest, ...rest] = await list(users.Agent);
    expect([latest, ...rest].map((item) => item?.ticket)).toEqual([two.id, one.id]);
    expect(await list(users.Agent, { limit: 1, offset: 1 })).toEqual(rest);
    for (const user of [users.Owner, users.outsider, users.stranger]) {
      expect(await list(user)).toEqual([]);
    }

    await app.call("read_notification", users.Agent, { id: latest?.id });
    expect(await list(users.Agent, { unread: true })).toMatchObject([{ ticket: one.id }]);
    expect(await list(users.Agent, { unread: false })).toMatchObject([{ ticket: two.id }]);
  });
});
