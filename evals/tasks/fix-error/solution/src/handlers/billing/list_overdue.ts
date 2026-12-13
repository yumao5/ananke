import { ok } from "@anankejs/runtime";
import type { ListOverdueHandler } from "../../../generated/context.ts";

const handler: ListOverdueHandler = async (_input, { db, clock }) =>
  ok(
    await db.invoices.select({
      where: { status: "Sent", due_on: { lt: clock.now().toISOString().slice(0, 10) } },
      orderBy: { due_on: "asc", id: "asc" },
    }),
  );

export default handler;
