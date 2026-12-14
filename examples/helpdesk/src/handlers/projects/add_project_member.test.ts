import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, failure, success } from "../../test-desk.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("add_project_member", () => {
  test("gives an agent access to the tickets of the project", async () => {
    const { users, project, openTicket } = await createDesk(app);
    const { id } = await openTicket();
    expect(await app.call("get_ticket", users.outsider, { id })).toEqual(failure("NotFound"));
    const input = { id: project.id, member: users.outsider.userId };
    success(await app.call("add_project_member", users.Admin, input), types.ProjectMember);
    success(await app.call("get_ticket", users.outsider, { id }), types.Ticket);
    expect(await app.call("add_project_member", users.Admin, input)).toEqual(
      failure("AlreadyMember"),
    );
  });

  test("only agents can be members", async () => {
    const { users, project } = await createDesk(app);
    const input = { id: project.id, member: users.Requester.userId };
    const result = await app.call("add_project_member", users.Admin, input);
    expect(result).toEqual(failure("NotAnAgent"));
  });

  test("the project and the user must exist in this tenant", async () => {
    const [a, b] = [await createDesk(app), await createDesk(app)];
    for (const input of [
      { id: b.project.id, member: a.users.outsider.userId },
      { id: a.project.id, member: b.users.outsider.userId },
    ]) {
      const result = await app.call("add_project_member", a.users.Admin, input);
      expect(result).toEqual(failure("NotFound"));
    }
  });
});
