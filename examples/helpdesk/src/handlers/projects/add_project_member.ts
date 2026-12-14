import { AnankeError, err, ok } from "@anankejs/runtime";
import type { AddProjectMemberHandler } from "../../../generated/context.ts";

const handler: AddProjectMemberHandler = async ({ id, member }, { db }) => {
  const [project, user] = [await db.projects.get(id), await db.users.get(member)];
  if (project === null || user === null) return err("NotFound");
  if (user.role !== "Agent") return err("NotAnAgent");
  try {
    // In a transaction of its own, because a failed statement would otherwise fail the request.
    const row = { project: id, member, pair: `${id}:${member}` };
    return ok(await db.transaction((tx) => tx.projectMembers.insert(row)));
  } catch (error) {
    if (error instanceof AnankeError && error.code === "Conflict") return err("AlreadyMember");
    throw error;
  }
};

export default handler;
