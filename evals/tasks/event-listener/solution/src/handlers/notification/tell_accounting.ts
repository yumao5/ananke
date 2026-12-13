import type { TellAccountingHandler } from "../../../generated/context.ts";

const handler: TellAccountingHandler = async ({ payload }, { db, email }) => {
  const invoice = await db.invoices.get(payload.invoice);
  const customer = invoice === null ? null : await db.customers.get(invoice.customer);
  if (customer === null) return;
  await email.send({
    to: "accounting@example.com",
    subject: "Invoice paid",
    text: `${customer.name} paid the invoice ${payload.invoice}.`,
  });
};

export default handler;
