import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import { createDesk } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("remind_stale_tickets", () => {
  test("reminds once of each open ticket without activity for two days", async () => {
    const [desk, other] = [await createDesk(app), await createDesk(app)];
    const at = (time: string) => {
      app.services.clock.now = () => new Date(time);
    };
    at("2026-01-01T12:00:00.000Z");
    const stale = await desk.openTicket();
    const closed = await desk.openTicket();
    await app.call("close_ticket", desk.users.Agent, { id: closed.id });
    const otherTenant = await other.openTicket();
    at("2026-01-02T12:00:00.000Z");
    await desk.openTicket();

    const run = () => app.call("remind_stale_tickets", desk.users.System);
    at("2026-01-03T12:00:00.000Z");
    expect(await run()).toEqual({ status: 200, body: 0 });
    at("2026-01-03T12:00:00.001Z");
    expect(await run()).toEqual({ status: 200, body: 1 });
    expect(await run()).toEqual({ status: 200, body: 0 });

    const changes = await app.inTenant(desk.id, (db) =>
      db.ticketChanges.select({ where: { action: "Reminded" } }),
    );
    expect(changes).toMatchObject([{ ticket: stale.id, actor: desk.users.System.userId }]);
    const untouched = await app.inTenant(other.id, (db) => db.tickets.get(otherTenant.id));
    expect(untouched?.reminded_at).toBeNull();

    // New activity starts the two days again.
    await app.call("add_comment", desk.users.Requester, { id: stale.id, body: "Hello?" });
    expect(await run()).toEqual({ status: 200, body: 0 });
    at("2026-01-05T12:00:00.002Z");
    expect(await run()).toEqual({ status: 200, body: 2 });
  });
});
