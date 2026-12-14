import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, failure, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("create_ticket", () => {
  test("gives the tickets of a project their own numbers", async () => {
    const { id, users, project, openTicket } = await createDesk(app);
    const created = await app.call("create_project", users.Owner, { name: "App", key: "APP" });
    const other = success(created, types.Project);
    const first = await openTicket({ title: "  Printer " });
    expect(first).toMatchObject({
      project: project.id,
      reference: "WEB-1",
      title: "Printer",
      priority: "Normal",
      status: "Open",
      requester: users.Requester.userId,
      assignee: null,
    });
    expect((await openTicket({ priority: "Urgent" })).reference).toBe("WEB-2");
    expect((await openTicket({ project: other.id })).reference).toBe("APP-1");
    const changes = await app.inTenant(id, (db) =>
      db.ticketChanges.select({ where: { ticket: first.id } }),
    );
    expect(changes).toMatchObject([{ action: "Created", actor: users.Requester.userId }]);
  });

  // The database of the tests runs one transaction at a time, so this does not test the locks.
  test("requests that arrive together get different numbers", async () => {
    const { openTicket } = await createDesk(app);
    const tickets = await Promise.all(Array.from({ length: 5 }, () => openTicket()));
    const numbers = tickets.map(({ reference }) => reference).sort();
    expect(numbers).toEqual(["WEB-1", "WEB-2", "WEB-3", "WEB-4", "WEB-5"]);
  });

  test.each([
    ["no title", { title: "  " }],
    ["a long title", { title: "a".repeat(201) }],
    ["a long description", { description: "a".repeat(10_001) }],
  ])("%s is refused", async (_, change) => {
    const { users, project } = await createDesk(app);
    const input = { project: project.id, title: "Printer", description: "", ...change };
    const result = await app.call("create_ticket", users.Requester, input);
    expect(result).toEqual(failure("InvalidText"));
  });

  test("the project must be in this tenant, and an agent must be a member", async () => {
    const [a, b] = [await createDesk(app), await createDesk(app)];
    const text = { title: "Printer", description: "" };
    for (const [user, project] of [
      [a.users.Requester, b.project.id],
      [a.users.outsider, a.project.id],
    ] as const) {
      const result = await app.call("create_ticket", user, { ...text, project });
      expect(result).toEqual(failure("NotFound"));
    }
  });
});
