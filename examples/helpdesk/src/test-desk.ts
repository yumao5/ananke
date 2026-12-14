// A help desk for the tests: people, a project and, when a test asks for one, a ticket.

import type { Identity } from "@anankejs/runtime";
import { expect } from "vitest";
import type { z } from "zod";
import type { Role } from "../generated/policies.ts";
import type { TestApp } from "../generated/testing.ts";
import * as types from "../generated/types.ts";

export type Desk = Awaited<ReturnType<typeof createDesk>>;

/**
 * A tenant with one project, `WEB`. Every user has a profile. `users.Agent` is a member of the
 * project, `outsider` is an agent who is not, and `stranger` is another requester.
 */
export async function createDesk(app: TestApp) {
  const { id, users, rows } = await app.createTenant();
  const { Owner, Admin, Agent, Requester, System } = users;
  const email = (name: string) => `${name.toLowerCase()}@${id}.example.com`;

  const { project, outsider, stranger } = await app.inTenant(id, async (db) => {
    // createTenant adds one row of every entity. These would be on the lists of every test.
    await db.notifications.delete({ id: rows.Notification.id });
    await db.ticketChanges.delete({ id: rows.TicketChange.id });
    await db.attachmentContents.delete({ id: rows.AttachmentContent.id });
    await db.attachments.delete({ id: rows.Attachment.id });
    await db.comments.delete({ id: rows.Comment.id });
    await db.ticketWords.delete({ id: rows.TicketWord.id });
    await db.ticketCounters.delete({ id: rows.TicketCounter.id });
    await db.tickets.delete({ id: rows.Ticket.id });
    await db.projectMembers.delete({ id: rows.ProjectMember.id });
    await db.projects.delete({ id: rows.Project.id });
    await db.profiles.delete({ id: rows.Profile.id });

    const outsider: Identity<Role> = {
      tenantId: id,
      userId: (await db.users.insert({ role: "Agent" })).id,
      role: "Agent",
    };
    const stranger: Identity<Role> = {
      tenantId: id,
      userId: (await db.users.insert({ role: "Requester" })).id,
      role: "Requester",
    };
    const addProfile = (person: string, name: string, role: types.Profile["role"]) =>
      db.profiles.insert({ person, name, email: email(name), role });
    await addProfile(Owner.userId, "Olga", "Owner");
    await addProfile(Admin.userId, "Adam", "Admin");
    await addProfile(Agent.userId, "Aisha", "Agent");
    await addProfile(Requester.userId, "Rosa", "Requester");
    await addProfile(outsider.userId, "Otto", "Agent");
    await addProfile(stranger.userId, "Sven", "Requester");

    const project = await db.projects.insert({ name: "Website", key: "WEB" });
    const member = Agent.userId;
    await db.projectMembers.insert({
      project: project.id,
      member,
      pair: `${project.id}:${member}`,
    });
    return { project, outsider, stranger };
  });

  return {
    id,
    users: { Owner, Admin, Agent, Requester, System, outsider, stranger },
    project,
    email,

    /** A ticket of the requester, unless `by` says otherwise. */
    async openTicket(
      input: Partial<types.CreateTicketInput> = {},
      by: Identity<Role> = Requester,
    ): Promise<types.Ticket> {
      const ticket = { project: project.id, title: "Printer", description: "It is on fire" };
      const result = await app.call("create_ticket", by, { ...ticket, ...input });
      return success(result, types.Ticket);
    },
  };
}

/** The body of a response that must be a success. */
export function success<T extends z.ZodType>(
  { status, body }: { status: number; body: unknown },
  schema: T,
): z.output<T> {
  expect({ status, body }).toMatchObject({ status: 200 });
  return schema.parse(body);
}

/** The response for a declared error. */
export function failure(error: string) {
  return { status: error === "NotFound" ? 404 : 409, body: { error, message: error } };
}
