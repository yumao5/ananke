import { err, ok } from "@anankejs/runtime";
import type { ListAttachmentsHandler } from "../../../generated/context.ts";
import { page } from "../../lib/page.ts";
import { findTicket } from "./shared.ts";

const handler: ListAttachmentsHandler = async ({ id, ...rest }, { db, user }) => {
  if ((await findTicket(db, user, id)) === null) return err("NotFound");
  return ok(
    await db.attachments.select({
      where: { ticket: id },
      orderBy: { created_at: "asc", id: "asc" },
      ...page(rest),
    }),
  );
};

export default handler;
