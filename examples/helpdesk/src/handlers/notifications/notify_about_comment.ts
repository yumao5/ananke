import type { NotifyAboutCommentHandler } from "../../../generated/context.ts";
import { notify } from "./shared.ts";

const handler: NotifyAboutCommentHandler = async ({ payload }, { db }) => {
  const comment = await db.comments.get(payload.comment);
  const ticket = comment === null ? null : await db.tickets.get(comment.ticket);
  if (comment === null || ticket === null) return;
  const recipients = new Set([
    ticket.requester,
    ...(ticket.assignee === null ? [] : [ticket.assignee]),
  ]);
  recipients.delete(comment.author);
  const text = `${ticket.reference} has a new comment: ${ticket.title}`;
  for (const recipient of recipients) {
    const isHidden =
      comment.visibility === "Internal" && (await db.users.get(recipient))?.role === "Requester";
    if (!isHidden) await notify(db, ticket, recipient, "Commented", text);
  }
};

export default handler;
