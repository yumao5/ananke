import { err, ok } from "@anankejs/runtime";
import type { ReadNotificationHandler } from "../../../generated/context.ts";

const handler: ReadNotificationHandler = async ({ id }, { db, user, clock }) => {
  const mine = { id, recipient: user.userId };
  const read_at = clock.now().toISOString();
  const [changed] = await db.notifications.update({ ...mine, read_at: null }, { read_at });
  const [notification] = changed ? [changed] : await db.notifications.select({ where: mine });
  return notification === undefined ? err("NotFound") : ok(notification);
};

export default handler;
