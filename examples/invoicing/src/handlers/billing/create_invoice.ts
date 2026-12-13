import { err, ok } from "@anankejs/runtime";
import type { CreateInvoiceHandler } from "../../../generated/context.ts";
import { isInvoiceable } from "../../lib/money.ts";

const handler: CreateInvoiceHandler = async ({ customer, amount, due_on, note }, { db }) => {
  if (!isInvoiceable(amount)) return err("InvalidAmount");
  // The database also refuses a customer of another tenant; this only gives a clear answer.
  if ((await db.customers.get(customer)) === null) return err("NotFound");
  return ok(await db.invoices.insert({ customer, amount, due_on, note }));
};

export default handler;
