import { ok } from "@anankejs/runtime";
import type { ListTicketsHandler } from "../../../generated/context.ts";
import { page } from "../../lib/page.ts";
import { visibleTickets } from "./shared.ts";

const handler: ListTicketsHandler = async (input, { db, user }) => {
  const { project, status, assignee } = input;
  const visible = await visibleTickets(db, user);
  // `where` takes one condition for a field, so the two on `project` become one here.
  const isHidden = project !== null && visible.project?.includes(project) === false;
  if (isHidden) return ok([]);
  return ok(
    await db.tickets.select({
      where: {
        ...visible,
        ...(project === null ? {} : { project }),
        ...(status === null ? {} : { status }),
        ...(assignee === null ? {} : { assignee }),
      },
      orderBy: { last_activity_at: "desc", id: "asc" },
      ...page(input),
    }),
  );
};

export default handler;
