import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, failure, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("remove_project_member", () => {
  test("takes the access to the tickets away", async () => {
    const { users, project, openTicket } = await createDesk(app);
    const { id } = await openTicket();
    success(await app.call("get_ticket", users.Agent, { id }), types.Ticket);
    const input = { id: project.id, member: users.Agent.userId };
    success(await app.call("remove_project_member", users.Admin, input), types.ProjectMember);
    expect(await app.call("get_ticket", users.Agent, { id })).toEqual(failure("NotFound"));
    expect(await app.call("remove_project_member", users.Admin, input)).toEqual(
      failure("NotFound"),
    );
  });
});
