// What the listeners of this module share.
import type { NotifyTeamContext } from "../../../generated/context.ts";
import type { Notification, Ticket } from "../../../generated/types.ts";
import { canSeeTicket } from "../../lib/access.ts";

type Db = NotifyTeamContext["db"];

/**
 * Saves a notification, unless the recipient may not see the ticket (any more). The text has the
 * title of the ticket in it. Returns whether it did.
 */
export async function notify(
  db: Db,
  ticket: Ticket,
  recipient: string,
  kind: Notification["kind"],
  text: string,
): Promise<boolean> {
  const user = await db.users.get(recipient);
  if (user === null) return false;
  const rows = await db.projectMembers.select({ where: { member: recipient } });
  const projects = rows.map(({ project }) => project);
  if (!canSeeTicket({ userId: user.id, role: user.role }, ticket, projects)) return false;
  await db.notifications.insert({ recipient, ticket: ticket.id, kind, text });
  return true;
}

/** The address of a user, or null when there is no profile. */
export async function emailOf(db: Db, person: string): Promise<string | null> {
  const [profile] = await db.profiles.select({ where: { person } });
  return profile?.email ?? null;
}
