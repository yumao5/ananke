import type { SendReceiptHandler } from "../../../generated/context.ts";
import { formatMoney } from "../../lib/money.ts";

const handler: SendReceiptHandler = async ({ payload }, { db, email }) => {
  const invoice = await db.invoices.get(payload.invoice);
  const customer = invoice === null ? null : await db.customers.get(invoice.customer);
  // Both can be gone by the time the event arrives.
  if (invoice === null || customer === null) return;
  await email.send({
    to: customer.email,
    subject: "Payment received",
    text: `Dear ${customer.name}, we received your payment of ${formatMoney(invoice.amount)}.`,
  });
};

export default handler;
