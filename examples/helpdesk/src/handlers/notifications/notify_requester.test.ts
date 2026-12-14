import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import { createDesk } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("notify_requester", () => {
  test("tells the requester, also by email, unless they closed it themselves", async () => {
    const { id: tenant, users, openTicket, email } = await createDesk(app);
    await app.call("close_ticket", users.Requester, { id: (await openTicket()).id });
    const saved = () => app.inTenant(tenant, (db) => db.notifications.select());
    expect(await saved()).toEqual([]);
    const { id } = await openTicket();
    await app.call("close_ticket", users.Agent, { id });
    expect(app.logged).toEqual([]);
    const text = "WEB-2 is closed: Printer";
    expect(await saved()).toMatchObject([
      { recipient: users.Requester.userId, ticket: id, kind: "Closed", text },
    ]);
    expect(app.services.emails).toMatchObject([{ to: email("Rosa"), subject: text }]);
  });
});
