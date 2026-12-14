import { err, ok } from "@anankejs/runtime";
import type { GetTicketHandler } from "../../../generated/context.ts";
import { findTicket } from "./shared.ts";

const handler: GetTicketHandler = async ({ id }, { db, user }) => {
  const ticket = await findTicket(db, user, id);
  return ticket === null ? err("NotFound") : ok(ticket);
};

export default handler;
