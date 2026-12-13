import { err, ok } from "@anankejs/runtime";
import type { GetInvoiceHandler } from "../../../generated/context.ts";

const handler: GetInvoiceHandler = async ({ id }, { db }) => {
  const invoice = await db.invoices.get(id);
  return invoice === null ? err("NotFound") : ok(invoice);
};

export default handler;
