import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, failure, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("list_ticket_changes", () => {
  test("has everything that happened, the latest first", async () => {
    const { users, openTicket } = await createDesk(app);
    const { id } = await openTicket();
    await app.call("assign_ticket", users.Admin, { id, assignee: users.Agent.userId });
    await app.call("add_comment", users.Agent, { id, body: "On my way" });
    const file = { name: "log.txt", content_type: "text/plain", base64: "aGVsbG8=" };
    await app.call("add_attachment", users.Requester, { id, ...file });
    await app.call("close_ticket", users.Agent, { id });
    const list = async (input: Record<string, unknown>) => {
      const result = await app.call("list_ticket_changes", users.Agent, { id, ...input });
      return success(result, types.ListTicketChangesOutput);
    };
    expect(await list({})).toMatchObject([
      { action: "Closed", actor: users.Agent.userId, detail: null },
      { action: "Attached", actor: users.Requester.userId, detail: "log.txt" },
      { action: "Commented", actor: users.Agent.userId, detail: "Public" },
      { action: "Assigned", actor: users.Admin.userId, detail: users.Agent.userId },
      { action: "Created", actor: users.Requester.userId, detail: null },
    ]);
    expect(await list({ limit: 1, offset: 4 })).toMatchObject([{ action: "Created" }]);
  });

  test("a hidden ticket is not found", async () => {
    const { users, openTicket } = await createDesk(app);
    const { id } = await openTicket();
    const result = await app.call("list_ticket_changes", users.outsider, { id });
    expect(result).toEqual(failure("NotFound"));
  });
});
