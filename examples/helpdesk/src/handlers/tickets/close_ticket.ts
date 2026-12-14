import type { CloseTicketHandler } from "../../../generated/context.ts";
import { recordChange, touchTicket } from "./shared.ts";

const handler: CloseTicketHandler = async ({ id }, { db, user, clock, emit }) => {
  const now = clock.now();
  const changes = { status: "Closed", closed_at: now.toISOString() } as const;
  const ticket = await touchTicket(db, user, id, now, changes);
  if (!ticket.ok) return ticket;
  await recordChange(db, user, id, "Closed");
  emit("TicketClosed", { ticket: id });
  return ticket;
};

export default handler;
