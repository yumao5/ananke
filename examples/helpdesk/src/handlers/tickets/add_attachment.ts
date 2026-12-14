import { err, ok } from "@anankejs/runtime";
import type { AddAttachmentHandler } from "../../../generated/context.ts";
import { checkFile } from "../../lib/file.ts";
import { recordChange, touchTicket } from "./shared.ts";

const handler: AddAttachmentHandler = async ({ id, ...file }, { db, user, clock }) => {
  const bytes = checkFile(file);
  if (typeof bytes !== "number") return err(bytes);
  const ticket = await touchTicket(db, user, id, clock.now());
  if (!ticket.ok) return ticket;
  const { name, content_type, base64 } = file;
  const uploaded_by = user.userId;
  const row = { ticket: id, uploaded_by, name, content_type, bytes };
  const attachment = await db.attachments.insert(row);
  await db.attachmentContents.insert({ attachment: attachment.id, base64 });
  await recordChange(db, user, id, "Attached", name);
  return ok(attachment);
};

export default handler;
