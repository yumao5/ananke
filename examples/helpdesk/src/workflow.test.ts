// The whole workflow over HTTP, with the two tenants that `pnpm dev` starts with.
import { afterAll, beforeAll, expect, test } from "vitest";
import { type Helpdesk, startHelpdesk } from "./dev-server.ts";

let desk: Helpdesk;
const emails: { to: string; subject: string }[] = [];
let now = new Date("2026-01-05T09:00:00.000Z");

beforeAll(async () => {
  desk = await startHelpdesk({
    port: 0,
    email: {
      async send(message) {
        emails.push(message);
      },
    },
    clock: { now: () => now },
  });
});
afterAll(() => desk.close());

/** The value of a result that must be a success. */
function value<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!result.ok) throw new Error(`The API answered ${result.error}`);
  return result.value;
}

test("a ticket from creation to closure, seen by nobody else", async () => {
  const acme = desk.tenants.acme.people;
  const globex = desk.tenants.globex.people;
  expect(value(await acme.Requester.api.get_organization()).name).toBe("Acme");
  expect(value(await globex.Requester.api.get_organization()).name).toBe("Globex");

  // The requester creates a ticket with a file.
  const [project] = value(await acme.Requester.api.list_projects());
  if (project === undefined) throw new Error("The seed has no project");
  const { id, reference } = value(
    await acme.Requester.api.create_ticket({
      project: project.id,
      title: "Invoice page is blank",
      description: "Since this morning",
      priority: "High",
    }),
  );
  const base64 = Buffer.from("screenshot").toString("base64");
  const file = value(
    await acme.Requester.api.add_attachment({
      id,
      name: "screen.png",
      content_type: "image/png",
      base64,
    }),
  );

  // The owner assigns it, and the agent hears about it.
  const agent = value(await acme.Owner.api.list_users()).find(({ role }) => role === "Agent");
  if (agent === undefined) throw new Error("The seed has no agent");
  value(await acme.Owner.api.assign_ticket({ id, assignee: agent.person }));
  await desk.idle();
  const unread = value(await acme.Agent.api.list_notifications({ unread: true }));
  expect(unread).toMatchObject([{ ticket: id, kind: "Assigned" }]);
  expect(emails).toMatchObject([{ to: agent.email }]);

  // The agent reads the file and answers.
  expect(value(await acme.Agent.api.get_attachment_content({ id: file.id })).base64).toBe(base64);
  value(await acme.Agent.api.add_comment({ id, body: "Looking into it" }));
  await desk.idle();
  expect(value(await acme.Requester.api.list_notifications())).toMatchObject([
    { ticket: id, kind: "Commented" },
  ]);

  // Nothing happens for two days, so the job reminds the agent.
  now = new Date("2026-01-08T09:00:00.000Z");
  await desk.runJobs();
  await desk.idle();
  expect(value(await acme.Agent.api.list_notifications({ unread: true }))[0]).toMatchObject({
    ticket: id,
    kind: "Stale",
  });

  // The other tenant sees nothing of it: not the ticket, the file or the notifications.
  for (const { api } of Object.values(globex)) {
    for (const result of [
      await api.get_ticket({ id }),
      await api.get_attachment_content({ id: file.id }),
      await api.add_comment({ id, body: "Hi" }),
      await api.close_ticket({ id }),
    ]) {
      expect(result).toMatchObject({ ok: false, status: 404 });
    }
    expect(value(await api.search_tickets({ query: "invoice blank" }))).toEqual([]);
    const tickets = value(await api.list_tickets());
    expect(tickets.map((ticket) => ticket.id)).not.toContain(id);
    const notifications = value(await api.list_notifications());
    expect(notifications.map(({ ticket }) => ticket)).not.toContain(id);
  }

  // The agent finds the ticket again and closes it.
  const found = value(await acme.Agent.api.search_tickets({ query: "blank invoice" }));
  expect(found.map((ticket) => ticket.reference)).toEqual([reference]);
  value(await acme.Agent.api.close_ticket({ id }));
  await desk.idle();
  expect(value(await acme.Requester.api.list_notifications({ limit: 1 }))).toMatchObject([
    { ticket: id, kind: "Closed" },
  ]);
  const changes = value(await acme.Agent.api.list_ticket_changes({ id }));
  expect(changes.map(({ action }) => action)).toEqual([
    "Closed",
    "Reminded",
    "Commented",
    "Assigned",
    "Attached",
    "Created",
  ]);
});

test("the roles have their limits", async () => {
  const { Owner, Admin, Agent, Requester } = desk.tenants.acme.people;
  const forbidden = { ok: false, status: 403, error: "Forbidden" };
  expect(await Requester.api.list_users()).toMatchObject(forbidden);
  expect(await Agent.api.create_project({ name: "App", key: "APP" })).toMatchObject(forbidden);
  expect(await Admin.api.set_organization({ name: "Mine" })).toMatchObject(forbidden);
  expect(await Owner.api.remind_stale_tickets()).toMatchObject(forbidden);
  expect(await Agent.api.ticket_report()).toMatchObject(forbidden);
});
