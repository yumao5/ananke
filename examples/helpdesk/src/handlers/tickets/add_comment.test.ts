import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, failure, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("add_comment", () => {
  test("adds a comment, public unless it says otherwise", async () => {
    const { users, openTicket } = await createDesk(app);
    const { id } = await openTicket();
    const add = async (input: Record<string, unknown>) => {
      const result = await app.call("add_comment", users.Agent, { id, ...input });
      return success(result, types.Comment);
    };
    const common = { ticket: id, author: users.Agent.userId };
    expect(await add({ body: " Hello " })).toMatchObject({
      ...common,
      body: "Hello",
      visibility: "Public",
    });
    expect(await add({ body: "Psst", visibility: "Internal" })).toMatchObject({
      ...common,
      visibility: "Internal",
    });
  });

  test("is an activity, after which the team can be reminded again", async () => {
    const { id: tenant, users, openTicket } = await createDesk(app);
    const { id } = await openTicket();
    const reminded_at = "2026-01-01T00:00:00.000Z";
    await app.inTenant(tenant, (db) => db.tickets.update({ id }, { reminded_at }));
    app.services.clock.now = () => new Date("2026-02-02T00:00:00.000Z");
    success(await app.call("add_comment", users.Requester, { id, body: "Hello?" }), types.Comment);
    const ticket = await app.inTenant(tenant, (db) => db.tickets.get(id));
    expect(ticket).toMatchObject({
      last_activity_at: "2026-02-02T00:00:00.000Z",
      reminded_at: null,
    });
  });

  test("what is not allowed", async () => {
    const { users, openTicket } = await createDesk(app);
    const { id } = await openTicket();
    const add = (user: typeof users.Agent, input: Record<string, unknown>) =>
      app.call("add_comment", user, { id, body: "Hello", ...input });
    expect(await add(users.Requester, { visibility: "Internal" })).toEqual(
      failure("InternalNotAllowed"),
    );
    expect(await add(users.Agent, { body: " " })).toEqual(failure("InvalidText"));
    expect(await add(users.Agent, { body: "a".repeat(10_001) })).toEqual(failure("InvalidText"));
    expect(await add(users.stranger, {})).toEqual(failure("NotFound"));
    await app.call("close_ticket", users.Agent, { id });
    expect(await add(users.Requester, {})).toEqual(failure("TicketIsClosed"));
  });
});
