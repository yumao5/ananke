import { err, ok } from "@anankejs/runtime";
import type { SendInvoiceHandler } from "../../../generated/context.ts";
import { formatMoney } from "../../lib/money.ts";

const handler: SendInvoiceHandler = async ({ id }, { db, email }) => {
  // Checks and changes the status in one step, so that two requests cannot both send it.
  const [sent] = await db.invoices.update({ id, status: "Draft" }, { status: "Sent" });
  if (sent === undefined) {
    return err((await db.invoices.get(id)) === null ? "NotFound" : "AlreadySent");
  }
  const customer = await db.customers.get(sent.customer);
  if (customer === null) return err("NotFound");
  // Last, because an email cannot be undone. If it fails, the invoice stays a draft.
  await email.send({
    to: customer.email,
    subject: `Invoice of ${formatMoney(sent.amount)}`,
    text: `Dear ${customer.name}, please pay ${formatMoney(sent.amount)} by ${sent.due_on}.`,
  });
  return ok(sent);
};

export default handler;
