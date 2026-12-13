import { err, ok } from "@anankejs/runtime";
import type { RecordPaymentHandler } from "../../../generated/context.ts";

// The request is one transaction, so every error below also undoes the payment.
const handler: RecordPaymentHandler = async ({ id, amount }, { db, emit }) => {
  // This update changes nothing, but it locks the invoice: a second payment at the same time waits
  // here, and then sees the first one in the sum below.
  const [invoice] = await db.invoices.update({ id, status: "Sent" }, { status: "Sent" });
  if (invoice === undefined) {
    return err((await db.invoices.get(id)) === null ? "NotFound" : "NotPayable");
  }
  if (amount.minor_units <= 0 || amount.currency !== invoice.amount.currency) {
    return err("InvalidAmount");
  }

  await db.payments.insert({ invoice: id, amount });
  const payments = await db.payments.select({ where: { invoice: id } });
  const paid = payments.reduce((sum, payment) => sum + payment.amount.minor_units, 0);
  if (paid > invoice.amount.minor_units) return err("InvalidAmount");
  if (paid < invoice.amount.minor_units) return ok(invoice);

  const [done] = await db.invoices.update({ id }, { status: "Paid" });
  if (done === undefined) return err("NotFound");
  emit("InvoicePaid", { invoice: id });
  return ok(done);
};

export default handler;
