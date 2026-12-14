import { AnankeError, err, ok } from "@anankejs/runtime";
import type { AddUserHandler } from "../../../generated/context.ts";

const handler: AddUserHandler = async ({ name, email, role }, { db, user }) => {
  const isManager = role === "Owner" || role === "Admin";
  if (isManager && user.role !== "Owner") return err("RoleNotAllowed");
  try {
    // In a transaction of its own, because a failed statement would otherwise fail the request.
    return ok(
      await db.transaction(async (tx) => {
        const { id: person } = await tx.users.insert({ role });
        return tx.profiles.insert({ person, name, email, role });
      }),
    );
  } catch (error) {
    if (error instanceof AnankeError && error.code === "Conflict") return err("EmailTaken");
    throw error;
  }
};

export default handler;
