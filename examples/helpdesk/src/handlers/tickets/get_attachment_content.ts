import { err, ok } from "@anankejs/runtime";
import type { GetAttachmentContentHandler } from "../../../generated/context.ts";
import { findTicket } from "./shared.ts";

const handler: GetAttachmentContentHandler = async ({ id }, { db, user }) => {
  const attachment = await db.attachments.get(id);
  if (attachment === null) return err("NotFound");
  if ((await findTicket(db, user, attachment.ticket)) === null) return err("NotFound");
  const [content] = await db.attachmentContents.select({ where: { attachment: id } });
  return content === undefined ? err("NotFound") : ok(content);
};

export default handler;
