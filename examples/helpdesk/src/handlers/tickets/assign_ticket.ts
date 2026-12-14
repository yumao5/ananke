import { err } from "@anankejs/runtime";
import type { AssignTicketHandler } from "../../../generated/context.ts";
import { canSeeTicket } from "../../lib/access.ts";
import { findTicket, memberProjects, recordChange, touchTicket } from "./shared.ts";

const handler: AssignTicketHandler = async ({ id, assignee }, { db, user, clock, emit }) => {
  const found = await findTicket(db, user, id);
  if (found === null) return err("NotFound");
  if (assignee !== null) {
    const person = await db.users.get(assignee);
    if (person === null || person.role === "Requester") return err("NotOnProject");
    const identity = { tenantId: user.tenantId, userId: person.id, role: person.role };
    const projects = await memberProjects(db, identity);
    if (!canSeeTicket(identity, found, projects)) return err("NotOnProject");
  }
  const ticket = await touchTicket(db, user, id, clock.now(), { assignee });
  if (!ticket.ok) return ticket;
  await recordChange(db, user, id, "Assigned", assignee);
  if (assignee !== null) emit("TicketAssigned", { ticket: id, assignee });
  return ticket;
};

export default handler;
