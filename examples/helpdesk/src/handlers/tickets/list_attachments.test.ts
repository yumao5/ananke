import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, failure, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("list_attachments", () => {
  test("has the files of one ticket, without their content", async () => {
    const { users, openTicket } = await createDesk(app);
    const { id } = await openTicket();
    const other = await openTicket();
    const add = (ticket: string, name: string) => {
      const file = { name, content_type: "text/plain", base64: "aGVsbG8=" };
      return app.call("add_attachment", users.Requester, { id: ticket, ...file });
    };
    await add(id, "a.txt");
    await add(id, "b.txt");
    await add(other.id, "c.txt");
    const list = (user: typeof users.Agent, input: Record<string, unknown> = {}) =>
      app.call("list_attachments", user, { id, ...input });
    const files = success(await list(users.Agent), types.ListAttachmentsOutput);
    expect(files.map(({ name }) => name)).toEqual(["a.txt", "b.txt"]);
    expect(JSON.stringify(files)).not.toContain("aGVsbG8=");
    expect(success(await list(users.Agent, { limit: 1 }), types.ListAttachmentsOutput)).toEqual(
      files.slice(0, 1),
    );
    expect(await list(users.stranger)).toEqual(failure("NotFound"));
  });
});
