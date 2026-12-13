import { AnankeError, err, ok } from "@anankejs/runtime";
import type { CreateCustomerHandler } from "../../../generated/context.ts";

const handler: CreateCustomerHandler = async ({ name, email }, { db }) => {
  try {
    // In a transaction of its own, because a failed statement would otherwise fail the request.
    return ok(await db.transaction((tx) => tx.customers.insert({ name, email })));
  } catch (error) {
    if (error instanceof AnankeError && error.code === "Conflict") return err("EmailTaken");
    throw error;
  }
};

export default handler;
