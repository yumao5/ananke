import type { NotifyAssigneeHandler } from "../../../generated/context.ts";
import { emailOf, notify } from "./shared.ts";

const handler: NotifyAssigneeHandler = async ({ payload, actorId }, { db, email }) => {
  const ticket = await db.tickets.get(payload.ticket);
  if (ticket === null || payload.assignee === actorId) return;
  const text = `${ticket.reference} is assigned to you: ${ticket.title}`;
  if (!(await notify(db, ticket, payload.assignee, "Assigned", text))) return;
  const to = await emailOf(db, payload.assignee);
  if (to !== null) await email.send({ to, subject: text, text: ticket.description });
};

export default handler;
