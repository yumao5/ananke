import { err, ok } from "@anankejs/runtime";
import type { CreateProjectHandler } from "../../../generated/context.ts";

const handler: CreateProjectHandler = async ({ name, customer }, { db }) => {
  if ((await db.customers.get(customer)) === null) return err("NotFound");
  return ok(await db.projects.insert({ name, customer }));
};

export default handler;
