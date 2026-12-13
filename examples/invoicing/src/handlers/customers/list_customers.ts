import { ok } from "@anankejs/runtime";
import type { ListCustomersHandler } from "../../../generated/context.ts";
import { page } from "../../lib/page.ts";

const handler: ListCustomersHandler = async (input, { db }) =>
  // The id decides between equal names, so that no customer is on two pages.
  ok(await db.customers.select({ orderBy: { name: "asc", id: "asc" }, ...page(input) }));

export default handler;
