import { ok } from "@anankejs/runtime";
import type { SetOrganizationHandler } from "../../../generated/context.ts";

const handler: SetOrganizationHandler = async ({ name }, { db }) => {
  const [changed] = await db.organizations.update({ key: "Main" }, { name });
  // Two first requests at the same time: `key` is unique, so one of them gets a Conflict.
  return ok(changed ?? (await db.organizations.insert({ key: "Main", name })));
};

export default handler;
