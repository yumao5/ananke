import { ok } from "@anankejs/runtime";
import type { TicketReportHandler } from "../../../generated/context.ts";

const handler: TicketReportHandler = async (_input, { db }) => {
  const projects = await db.projects.select({ orderBy: { name: "asc", id: "asc" } });
  // `db` cannot count, so this reads every ticket of the tenant.
  const tickets = await db.tickets.select();
  return ok(
    projects.map(({ id, name }) => {
      const all = tickets.filter(({ project }) => project === id);
      const open = all.filter(({ status }) => status === "Open");
      const unassigned = open.filter(({ assignee }) => assignee === null).length;
      const closed = all.length - open.length;
      return { project: id, name, open: open.length, closed, unassigned };
    }),
  );
};

export default handler;
