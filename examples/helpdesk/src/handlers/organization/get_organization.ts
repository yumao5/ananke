import { err, ok } from "@anankejs/runtime";
import type { GetOrganizationHandler } from "../../../generated/context.ts";

const handler: GetOrganizationHandler = async (_input, { db }) => {
  const [organization] = await db.organizations.select({ where: { key: "Main" } });
  return organization === undefined ? err("NotFound") : ok(organization);
};

export default handler;
