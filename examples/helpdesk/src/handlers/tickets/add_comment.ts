import { err, ok } from "@anankejs/runtime";
import type { AddCommentHandler } from "../../../generated/context.ts";
import { cleanText, MAX_TEXT } from "../../lib/text.ts";
import { recordChange, touchTicket } from "./shared.ts";

const handler: AddCommentHandler = async ({ id, ...input }, { db, user, clock, emit }) => {
  const body = cleanText(input.body, MAX_TEXT);
  if (body === null) return err("InvalidText");
  const visibility = input.visibility ?? "Public";
  if (visibility === "Internal" && user.role === "Requester") return err("InternalNotAllowed");
  const ticket = await touchTicket(db, user, id, clock.now());
  if (!ticket.ok) return ticket;
  const comment = await db.comments.insert({ ticket: id, author: user.userId, body, visibility });
  await recordChange(db, user, id, "Commented", visibility);
  emit("CommentAdded", { comment: comment.id });
  return ok(comment);
};

export default handler;
