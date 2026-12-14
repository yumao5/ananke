import { ok } from "@anankejs/runtime";
import type { ListUsersHandler } from "../../../generated/context.ts";
import { page } from "../../lib/page.ts";

const handler: ListUsersHandler = async (input, { db }) =>
  ok(await db.profiles.select({ orderBy: { name: "asc", id: "asc" }, ...page(input) }));

export default handler;
