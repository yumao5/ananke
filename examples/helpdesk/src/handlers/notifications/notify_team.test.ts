import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import { createDesk } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("notify_team", () => {
  test("tells the assignee, or all agents of the project when there is none", async () => {
    const { id: tenant, users, project, openTicket } = await createDesk(app);
    const member = { id: project.id, member: users.outsider.userId };
    await app.call("add_project_member", users.Admin, member);
    const { id } = await openTicket();
    const recipients = async () => {
      await app.emit("TicketStale", users.System, { ticket: id });
      return app.inTenant(tenant, async (db) =>
        (await db.notifications.delete({ kind: "Stale" })).map(({ recipient }) => recipient).sort(),
      );
    };
    expect(await recipients()).toEqual([users.Agent.userId, users.outsider.userId].sort());
    await app.call("assign_ticket", users.Admin, { id, assignee: users.Admin.userId });
    expect(await recipients()).toEqual([users.Admin.userId]);
    expect(app.logged).toEqual([]);
  });
});
