import { err, ok } from "@anankejs/runtime";
import type { ChangeRoleHandler } from "../../../generated/context.ts";

const handler: ChangeRoleHandler = async ({ id, role }, { db }) => {
  // Changes nothing, but locks the owners: two owners cannot remove each other at the same time.
  const owners = await db.users.update({ role: "Owner" }, { role: "Owner" });
  const isLastOwner = owners.length === 1 && owners[0]?.id === id;
  if (isLastOwner && role !== "Owner") return err("LastOwner");
  // The user for jobs has no profile, so it is not found either.
  const [profile] = await db.profiles.update({ person: id }, { role });
  if (profile === undefined) return err("NotFound");
  await db.users.update({ id }, { role });
  return ok(profile);
};

export default handler;
