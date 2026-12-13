import { ok } from "@anankejs/runtime";
import type { ListNotesHandler } from "../../../generated/context.ts";

const handler: ListNotesHandler = async (_input, { db }) =>
  ok(await db.notes.select({ orderBy: { created_at: "desc" }, limit: 100 }));

export default handler;
