import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, failure, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("read_notification", () => {
  test("only the recipient can read it, and the first time counts", async () => {
    const { id: tenant, users, openTicket } = await createDesk(app);
    const ticket = await openTicket();
    const { id } = await app.inTenant(tenant, (db) =>
      db.notifications.insert({
        recipient: users.Agent.userId,
        ticket: ticket.id,
        kind: "Assigned",
        text: "Yours",
      }),
    );
    const read = (user: typeof users.Agent) => app.call("read_notification", user, { id });
    for (const user of [users.Owner, users.Requester]) {
      expect(await read(user)).toEqual(failure("NotFound"));
    }
    const first = success(await read(users.Agent), types.Notification);
    expect(first.read_at).toBe(app.services.clock.now().toISOString());
    app.services.clock.now = () => new Date("2030-01-01T00:00:00.000Z");
    expect(success(await read(users.Agent), types.Notification).read_at).toBe(first.read_at);
  });
});
