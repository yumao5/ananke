import { ok } from "@anankejs/runtime";
import type { ListProjectsHandler } from "../../../generated/context.ts";
import { page } from "../../lib/page.ts";

const handler: ListProjectsHandler = async (input, { db }) =>
  ok(await db.projects.select({ orderBy: { name: "asc", id: "asc" }, ...page(input) }));

export default handler;
