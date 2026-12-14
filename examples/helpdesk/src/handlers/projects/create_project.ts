import { AnankeError, err, ok } from "@anankejs/runtime";
import type { CreateProjectHandler } from "../../../generated/context.ts";

const KEY = /^[A-Z][A-Z0-9]{1,9}$/;

const handler: CreateProjectHandler = async ({ name, key }, { db }) => {
  if (!KEY.test(key)) return err("InvalidKey");
  try {
    // In a transaction of its own, because a failed statement would otherwise fail the request.
    return ok(await db.transaction((tx) => tx.projects.insert({ name, key })));
  } catch (error) {
    if (error instanceof AnankeError && error.code === "Conflict") return err("KeyTaken");
    throw error;
  }
};

export default handler;
