import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, failure, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("assign_ticket", () => {
  test("gives the ticket to someone, and takes it back", async () => {
    const { id: tenant, users, openTicket } = await createDesk(app);
    const { id } = await openTicket();
    const assign = async (assignee: string | null) => {
      const result = await app.call("assign_ticket", users.Agent, { id, assignee });
      return success(result, types.Ticket).assignee;
    };
    expect(await assign(users.Agent.userId)).toBe(users.Agent.userId);
    expect(await assign(users.Owner.userId)).toBe(users.Owner.userId);
    expect(await assign(null)).toBeNull();
    const changes = await app.inTenant(tenant, (db) =>
      db.ticketChanges.select({ where: { action: "Assigned" }, orderBy: { created_at: "asc" } }),
    );
    expect(changes.map(({ detail }) => detail)).toEqual([
      users.Agent.userId,
      users.Owner.userId,
      null,
    ]);
    expect(app.logged).toEqual([]);
  });

  test("the assignee must be on the project", async () => {
    const [a, b] = [await createDesk(app), await createDesk(app)];
    const { id } = await a.openTicket();
    const { outsider, Requester, System } = a.users;
    for (const { userId: assignee } of [outsider, Requester, System, b.users.Owner]) {
      const result = await app.call("assign_ticket", a.users.Agent, { id, assignee });
      expect(result).toEqual(failure("NotOnProject"));
    }
  });

  test("a hidden ticket is not found, and a closed one cannot be assigned", async () => {
    const { users, openTicket } = await createDesk(app);
    const { id } = await openTicket();
    const input = { id, assignee: users.Owner.userId };
    expect(await app.call("assign_ticket", users.outsider, input)).toEqual(failure("NotFound"));
    await app.call("close_ticket", users.Owner, { id });
    expect(await app.call("assign_ticket", users.Agent, input)).toEqual(failure("TicketIsClosed"));
  });
});
