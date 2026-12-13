import { err, ok } from "@anankejs/runtime";
import type { GetOpenAmountHandler } from "../../../generated/context.ts";

const handler: GetOpenAmountHandler = async ({ id }, { db }) => {
  if ((await db.customers.get(id)) === null) return err("NotFound");
  const invoices = await db.invoices.select({ where: { customer: id, status: "Sent" } });
  return ok(invoices.reduce((sum, { amount }) => sum + amount.minor_units, 0));
};

export default handler;
