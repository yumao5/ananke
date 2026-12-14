import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import { createDesk } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("ticket_report", () => {
  test("counts the tickets of each project of the own tenant", async () => {
    const { users, project, openTicket } = await createDesk(app);
    await (await createDesk(app)).openTicket();
    await app.call("create_project", users.Owner, { name: "App", key: "APP" });
    const [first, second] = [await openTicket(), await openTicket()];
    await openTicket();
    await app.call("close_ticket", users.Agent, { id: first.id });
    await app.call("assign_ticket", users.Agent, { id: second.id, assignee: users.Agent.userId });
    const { status, body } = await app.call("ticket_report", users.Admin);
    expect({ status, body }).toEqual({
      status: 200,
      body: [
        { project: expect.any(String), name: "App", open: 0, closed: 0, unassigned: 0 },
        { project: project.id, name: "Website", open: 2, closed: 1, unassigned: 1 },
      ],
    });
  });
});
