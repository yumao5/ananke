import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import { createDesk } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("notify_assignee", () => {
  test("tells the assignee, also by email, unless they did it themselves", async () => {
    const { id: tenant, users, openTicket, email } = await createDesk(app);
    const { id } = await openTicket();
    const assign = (user: typeof users.Agent) =>
      app.call("assign_ticket", user, { id, assignee: users.Agent.userId });
    const saved = () => app.inTenant(tenant, (db) => db.notifications.select());
    await assign(users.Agent);
    expect(await saved()).toEqual([]);
    await assign(users.Admin);
    expect(app.logged).toEqual([]);
    const text = "WEB-1 is assigned to you: Printer";
    expect(await saved()).toMatchObject([
      { recipient: users.Agent.userId, ticket: id, kind: "Assigned", text, read_at: null },
    ]);
    expect(app.services.emails).toMatchObject([{ to: email("Aisha"), subject: text }]);
  });

  test("does nothing when the assignee has lost access in the meantime", async () => {
    const { id: tenant, users, openTicket } = await createDesk(app);
    const { id } = await openTicket();
    const payload = { ticket: id, assignee: users.outsider.userId };
    const before = app.services.emails.length;
    await app.emit("TicketAssigned", users.Admin, payload);
    expect(app.logged).toEqual([]);
    expect(await app.inTenant(tenant, (db) => db.notifications.select())).toEqual([]);
    expect(app.services.emails).toHaveLength(before);
  });
});
