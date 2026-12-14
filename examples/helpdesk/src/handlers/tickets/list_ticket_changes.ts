import { err, ok } from "@anankejs/runtime";
import type { ListTicketChangesHandler } from "../../../generated/context.ts";
import { page } from "../../lib/page.ts";
import { findTicket } from "./shared.ts";

const handler: ListTicketChangesHandler = async ({ id, ...rest }, { db, user }) => {
  if ((await findTicket(db, user, id)) === null) return err("NotFound");
  return ok(
    await db.ticketChanges.select({
      where: { ticket: id },
      orderBy: { created_at: "desc", id: "asc" },
      ...page(rest),
    }),
  );
};

export default handler;
