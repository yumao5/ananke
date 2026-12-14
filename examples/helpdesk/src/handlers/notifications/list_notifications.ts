import { ok } from "@anankejs/runtime";
import type { ListNotificationsHandler } from "../../../generated/context.ts";
import { page } from "../../lib/page.ts";

const handler: ListNotificationsHandler = async ({ unread, ...rest }, { db, user }) =>
  ok(
    await db.notifications.select({
      where: {
        recipient: user.userId,
        ...(unread === null ? {} : { read_at: unread ? null : { not: null } }),
      },
      orderBy: { created_at: "desc", id: "asc" },
      ...page(rest),
    }),
  );

export default handler;
