import { err, ok } from "@anankejs/runtime";
import type { CloseProjectHandler } from "../../../generated/context.ts";

const handler: CloseProjectHandler = async ({ id }, { db }) => {
  const [closed] = await db.projects.update({ id, status: "Active" }, { status: "Closed" });
  if (closed !== undefined) return ok(closed);
  return err((await db.projects.get(id)) === null ? "NotFound" : "AlreadyClosed");
};

export default handler;
