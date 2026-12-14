import type { NotifyRequesterHandler } from "../../../generated/context.ts";
import { emailOf, notify } from "./shared.ts";

const handler: NotifyRequesterHandler = async ({ payload, actorId }, { db, email }) => {
  const ticket = await db.tickets.get(payload.ticket);
  if (ticket === null || ticket.requester === actorId) return;
  const text = `${ticket.reference} is closed: ${ticket.title}`;
  if (!(await notify(db, ticket, ticket.requester, "Closed", text))) return;
  const to = await emailOf(db, ticket.requester);
  if (to !== null) await email.send({ to, subject: text, text });
};

export default handler;
