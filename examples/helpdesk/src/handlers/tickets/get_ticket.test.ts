import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, failure, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("get_ticket", () => {
  test("only the people of the ticket can read it", async () => {
    const [a, b] = [await createDesk(app), await createDesk(app)];
    const ticket = await a.openTicket();
    const { Owner, Admin, Agent, Requester, outsider, stranger } = a.users;
    const get = (user: typeof Owner) => app.call("get_ticket", user, { id: ticket.id });
    for (const user of [Owner, Admin, Agent, Requester]) {
      expect(success(await get(user), types.Ticket)).toEqual(ticket);
    }
    for (const user of [outsider, stranger, b.users.Owner]) {
      expect(await get(user)).toEqual(failure("NotFound"));
    }
  });
});
