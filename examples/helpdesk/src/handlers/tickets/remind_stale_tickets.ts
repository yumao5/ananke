import { ok } from "@anankejs/runtime";
import type { RemindStaleTicketsHandler } from "../../../generated/context.ts";
import { recordChange } from "./shared.ts";

const STALE_AFTER = 48 * 60 * 60 * 1000;

const handler: RemindStaleTicketsHandler = async (_input, { db, user, clock, emit }) => {
  const now = clock.now();
  const before = new Date(now.getTime() - STALE_AFTER).toISOString();
  // The condition and the change are one step: two runs at the same time do not remind twice.
  const stale = await db.tickets.update(
    { status: "Open", last_activity_at: { lt: before }, reminded_at: null },
    { reminded_at: now.toISOString() },
  );
  for (const { id } of stale) {
    await recordChange(db, user, id, "Reminded");
    emit("TicketStale", { ticket: id });
  }
  return ok(stale.length);
};

export default handler;
