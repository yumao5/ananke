import type { NotifyOnPaidHandler } from "../../../generated/context.ts";

const handler: NotifyOnPaidHandler = async ({ payload }, { db, email }) => {
  const invoice = await db.invoices.get(payload.invoice);
  const customer = invoice === null ? null : await db.customers.get(invoice.customer);
  if (customer === null) return;
  await email.send({
    to: customer.email,
    subject: "Payment received",
    text: `Dear ${customer.name}, thank you for your payment.`,
  });
};

export default handler;
