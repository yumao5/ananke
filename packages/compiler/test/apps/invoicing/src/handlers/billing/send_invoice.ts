import { err, ok } from "@anankejs/runtime";
import type { SendInvoiceHandler } from "../../../generated/context.ts";

const handler: SendInvoiceHandler = async ({ id }, { db, email }) => {
  const [sent] = await db.invoices.update({ id, status: "Draft" }, { status: "Sent" });
  if (sent === undefined) {
    return err((await db.invoices.get(id)) === null ? "NotFound" : "AlreadySent");
  }
  const customer = await db.customers.get(sent.customer);
  if (customer === null) return err("NotFound");
  await email.send({
    to: customer.email,
    subject: "Your invoice",
    text: `Dear ${customer.name}, your invoice ${id} is ready.`,
  });
  return ok(sent);
};

export default handler;
