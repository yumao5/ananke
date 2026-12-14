import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, failure, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("close_ticket", () => {
  test("an agent or the requester closes the ticket, once", async () => {
    const { id: tenant, users, openTicket } = await createDesk(app);
    for (const user of [users.Agent, users.Requester]) {
      const { id } = await openTicket();
      const closed = success(await app.call("close_ticket", user, { id }), types.Ticket);
      expect(closed.status).toBe("Closed");
      expect(closed.closed_at).toBe(closed.last_activity_at);
      expect(await app.call("close_ticket", user, { id })).toEqual(failure("TicketIsClosed"));
      const changes = await app.inTenant(tenant, (db) =>
        db.ticketChanges.select({ where: { ticket: id, action: "Closed" } }),
      );
      expect(changes).toMatchObject([{ actor: user.userId }]);
    }
  });

  test("nobody else finds it, and it stays open", async () => {
    const [a, b] = [await createDesk(app), await createDesk(app)];
    const { id } = await a.openTicket();
    for (const user of [a.users.outsider, a.users.stranger, b.users.Owner]) {
      expect(await app.call("close_ticket", user, { id })).toEqual(failure("NotFound"));
    }
    const ticket = await app.inTenant(a.id, (db) => db.tickets.get(id));
    expect(ticket?.status).toBe("Open");
  });
});
