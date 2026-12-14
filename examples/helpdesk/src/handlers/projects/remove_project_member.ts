import { err, ok } from "@anankejs/runtime";
import type { RemoveProjectMemberHandler } from "../../../generated/context.ts";

const handler: RemoveProjectMemberHandler = async ({ id, member }, { db }) => {
  const [removed] = await db.projectMembers.delete({ project: id, member });
  return removed === undefined ? err("NotFound") : ok(removed);
};

export default handler;
