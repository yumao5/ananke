import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import { createDesk } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("notify_about_comment", () => {
  test("tells the requester and the assignee, but not the author", async () => {
    const { id: tenant, users, openTicket } = await createDesk(app);
    const { id } = await openTicket();
    await app.call("assign_ticket", users.Agent, { id, assignee: users.Agent.userId });
    const recipients = async (user: typeof users.Agent, visibility: string) => {
      await app.call("add_comment", user, { id, body: "Hello", visibility });
      return app.inTenant(tenant, async (db) => {
        const rows = await db.notifications.delete({ ticket: id });
        expect(rows.map(({ text }) => text)).toEqual(
          rows.map(() => "WEB-1 has a new comment: Printer"),
        );
        return rows.map(({ recipient }) => recipient).sort();
      });
    };
    expect(await recipients(users.Agent, "Public")).toEqual([users.Requester.userId]);
    expect(await recipients(users.Requester, "Public")).toEqual([users.Agent.userId]);
    expect(await recipients(users.Admin, "Public")).toEqual(
      [users.Requester.userId, users.Agent.userId].sort(),
    );
    // An internal comment is a secret, and so is that there is one.
    expect(await recipients(users.Admin, "Internal")).toEqual([users.Agent.userId]);
    expect(app.logged).toEqual([]);
  });

  test("tells nobody who lost access", async () => {
    const { id: tenant, users, project, openTicket } = await createDesk(app);
    const { id } = await openTicket();
    await app.call("assign_ticket", users.Agent, { id, assignee: users.Agent.userId });
    const member = { id: project.id, member: users.Agent.userId };
    await app.call("remove_project_member", users.Admin, member);
    await app.call("add_comment", users.Requester, { id, body: "Hello?" });
    expect(await app.inTenant(tenant, (db) => db.notifications.select())).toEqual([]);
  });
});
