import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, failure, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

const file = { name: "log.txt", content_type: "text/plain", base64: "aGVsbG8=" };

describe("add_attachment", () => {
  test("saves the file", async () => {
    const { users, openTicket } = await createDesk(app);
    const { id } = await openTicket();
    const result = await app.call("add_attachment", users.Requester, { id, ...file });
    expect(success(result, types.Attachment)).toMatchObject({
      ticket: id,
      uploaded_by: users.Requester.userId,
      name: "log.txt",
      content_type: "text/plain",
      bytes: 5,
    });
  });

  test("what is not allowed", async () => {
    const { users, openTicket } = await createDesk(app);
    const { id } = await openTicket();
    const add = (user: typeof users.Agent, change: Record<string, unknown> = {}) =>
      app.call("add_attachment", user, { id, ...file, ...change });
    expect(await add(users.Agent, { base64: "?" })).toEqual(failure("InvalidFile"));
    const large = Buffer.alloc(1_000_001).toString("base64");
    expect(await add(users.Agent, { base64: large })).toEqual(failure("TooLarge"));
    expect(await add(users.stranger)).toEqual(failure("NotFound"));
    await app.call("close_ticket", users.Agent, { id });
    expect(await add(users.Agent)).toEqual(failure("TicketIsClosed"));
  });
});
