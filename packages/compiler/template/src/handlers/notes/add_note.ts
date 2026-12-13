import { ok } from "@anankejs/runtime";
import type { AddNoteHandler } from "../../../generated/context.ts";

const handler: AddNoteHandler = async ({ text }, { db }) => ok(await db.notes.insert({ text }));

export default handler;
