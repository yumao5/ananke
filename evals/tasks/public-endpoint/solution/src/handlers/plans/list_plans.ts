import { ok } from "@anankejs/runtime";
import type { ListPlansHandler } from "../../../generated/context.ts";

const handler: ListPlansHandler = async (_input, { db }) =>
  ok(await db.plans.select({ orderBy: { code: "asc" } }));

export default handler;
