import { err, ok } from "@anankejs/runtime";
import type { MarkPaidHandler } from "../../../generated/context.ts";

const handler: MarkPaidHandler = async ({ id }, { db, emit }) => {
  const [paid] = await db.invoices.update({ id }, { status: "Paid" });
  if (paid === undefined) return err("NotFound");
  emit("InvoicePaid", { invoice: id, amount: paid.amount });
  return ok(paid);
};

export default handler;
