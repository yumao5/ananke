import type { NotifyTeamHandler } from "../../../generated/context.ts";
import { notify } from "./shared.ts";

const handler: NotifyTeamHandler = async ({ payload }, { db }) => {
  const ticket = await db.tickets.get(payload.ticket);
  if (ticket === null) return;
  const members = await db.projectMembers.select({ where: { project: ticket.project } });
  const team = ticket.assignee === null ? members.map(({ member }) => member) : [ticket.assignee];
  const text = `${ticket.reference} has been quiet for two days: ${ticket.title}`;
  for (const recipient of team) await notify(db, ticket, recipient, "Stale", text);
};

export default handler;
