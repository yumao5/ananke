import { err, ok } from "@anankejs/runtime";
import type { ListCommentsHandler } from "../../../generated/context.ts";
import { page } from "../../lib/page.ts";
import { findTicket } from "./shared.ts";

const handler: ListCommentsHandler = async ({ id, ...rest }, { db, user }) => {
  if ((await findTicket(db, user, id)) === null) return err("NotFound");
  return ok(
    await db.comments.select({
      where: user.role === "Requester" ? { ticket: id, visibility: "Public" } : { ticket: id },
      orderBy: { created_at: "asc", id: "asc" },
      ...page(rest),
    }),
  );
};

export default handler;
