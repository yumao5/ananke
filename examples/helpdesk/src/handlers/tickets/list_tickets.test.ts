import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("list_tickets", () => {
  test("everyone gets the tickets that they may see, the latest activity first", async () => {
    const { users, openTicket } = await createDesk(app);
    await (await createDesk(app)).openTicket({ title: "Other tenant" });
    const at = (hour: number) => {
      app.services.clock.now = () => new Date(Date.UTC(2026, 0, 1, hour));
    };
    at(1);
    const first = await openTicket({ title: "First" });
    at(2);
    await openTicket({ title: "Second" }, users.stranger);
    at(3);
    await openTicket({ title: "Third" });
    at(4);
    const assign = { id: first.id, assignee: users.Agent.userId };
    success(await app.call("assign_ticket", users.Admin, assign), types.Ticket);
    at(5);
    const third = await app.call("list_tickets", users.Owner, { limit: 1, offset: 1 });
    const [{ id } = { id: "" }] = success(third, types.ListTicketsOutput);
    success(await app.call("close_ticket", users.Admin, { id }), types.Ticket);

    const titles = async (user: keyof typeof users, input: Record<string, unknown> = {}) => {
      const result = await app.call("list_tickets", users[user], input);
      return success(result, types.ListTicketsOutput).map(({ title }) => title);
    };
    for (const user of ["Owner", "Admin", "Agent"] as const) {
      expect(await titles(user)).toEqual(["Third", "First", "Second"]);
    }
    expect(await titles("outsider")).toEqual([]);
    expect(await titles("Requester")).toEqual(["Third", "First"]);
    expect(await titles("stranger")).toEqual(["Second"]);

    expect(await titles("Agent", { status: "Closed" })).toEqual(["Third"]);
    expect(await titles("Agent", { assignee: users.Agent.userId })).toEqual(["First"]);
    expect(await titles("Agent", { limit: 1, offset: 2 })).toEqual(["Second"]);
  });

  test("the filter on a project does not widen what an agent may see", async () => {
    const { users, project, openTicket } = await createDesk(app);
    await openTicket();
    const count = async (user: keyof typeof users, id: string) => {
      const result = await app.call("list_tickets", users[user], { project: id });
      return success(result, types.ListTicketsOutput).length;
    };
    expect(await count("Agent", project.id)).toBe(1);
    expect(await count("outsider", project.id)).toBe(0);
    expect(await count("Agent", crypto.randomUUID())).toBe(0);
  });
});
