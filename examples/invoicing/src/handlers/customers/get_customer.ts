import { err, ok } from "@anankejs/runtime";
import type { GetCustomerHandler } from "../../../generated/context.ts";

const handler: GetCustomerHandler = async ({ id }, { db }) => {
  const customer = await db.customers.get(id);
  return customer === null ? err("NotFound") : ok(customer);
};

export default handler;
