import { ok } from "@anankejs/runtime";
import type { ListInvoicesHandler } from "../../../generated/context.ts";
import { page } from "../../lib/page.ts";

const handler: ListInvoicesHandler = async ({ status, ...rest }, { db }) =>
  ok(
    await db.invoices.select({
      where: status === null ? {} : { status },
      orderBy: { due_on: "asc", id: "asc" },
      ...page(rest),
    }),
  );

export default handler;
