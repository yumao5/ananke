import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, failure, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("get_attachment_content", () => {
  test("only the people of the ticket can read the file", async () => {
    const [a, b] = [await createDesk(app), await createDesk(app)];
    const ticket = await a.openTicket();
    const file = { name: "log.txt", content_type: "text/plain", base64: "aGVsbG8=" };
    const added = await app.call("add_attachment", a.users.Requester, { id: ticket.id, ...file });
    const { id } = success(added, types.Attachment);
    const { Owner, Agent, Requester, outsider, stranger } = a.users;
    const get = (user: typeof Owner) => app.call("get_attachment_content", user, { id });
    for (const user of [Owner, Agent, Requester]) {
      const content = success(await get(user), types.AttachmentContent);
      expect(content).toMatchObject({ attachment: id, base64: file.base64 });
    }
    for (const user of [outsider, stranger, b.users.Owner]) {
      expect(await get(user)).toEqual(failure("NotFound"));
    }
  });
});
