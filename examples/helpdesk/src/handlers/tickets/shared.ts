// What the handlers of this module share.
import { err, ok, type Result } from "@anankejs/runtime";
import type { GetTicketContext } from "../../../generated/context.ts";
import type { Ticket, TicketChange } from "../../../generated/types.ts";
import { ticketFilter } from "../../lib/access.ts";

// Every handler of the module has the same `db`, whatever its endpoint is.
type Db = GetTicketContext["db"];
type User = GetTicketContext["user"];

/** The projects that the user is a member of. Only agents are. */
export async function memberProjects(db: Db, { userId, role }: User): Promise<string[]> {
  if (role !== "Agent") return [];
  const rows = await db.projectMembers.select({ where: { member: userId } });
  return rows.map(({ project }) => project);
}

/** The condition on `db.tickets` for what the user may see. */
export async function visibleTickets(db: Db, user: User) {
  return ticketFilter(user, await memberProjects(db, user));
}

/** The ticket, or null when there is none that the user may see. */
export async function findTicket(db: Db, user: User, id: string): Promise<Ticket | null> {
  const where = { ...(await visibleTickets(db, user)), id };
  const [ticket] = await db.tickets.select({ where });
  return ticket ?? null;
}

/**
 * Changes an open ticket that the user may see, and records the activity. The condition and the
 * change are one step, so nobody can close the ticket in between.
 */
export async function touchTicket(
  db: Db,
  user: User,
  id: string,
  now: Date,
  changes: Partial<Pick<Ticket, "assignee" | "status" | "closed_at">> = {},
): Promise<Result<Ticket, "NotFound" | "TicketIsClosed">> {
  const where = { ...(await visibleTickets(db, user)), id, status: "Open" } as const;
  const activity = { last_activity_at: now.toISOString(), reminded_at: null };
  const [ticket] = await db.tickets.update(where, { ...changes, ...activity });
  if (ticket !== undefined) return ok(ticket);
  return err((await findTicket(db, user, id)) === null ? "NotFound" : "TicketIsClosed");
}

/** Adds to the audit history. Part of the transaction, unlike an event: it cannot be lost. */
export async function recordChange(
  db: Db,
  user: User,
  ticket: string,
  action: TicketChange["action"],
  detail: string | null = null,
): Promise<void> {
  await db.ticketChanges.insert({ ticket, actor: user.userId, action, detail });
}
