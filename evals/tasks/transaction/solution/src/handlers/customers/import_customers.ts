import { AnankeError, ok } from "@anankejs/runtime";
import type { ImportCustomersHandler } from "../../../generated/context.ts";

const handler: ImportCustomersHandler = async ({ emails }, { db }) => {
  const created = [];
  for (const email of emails) {
    const [name = email] = email.split("@");
    try {
      created.push(await db.transaction((tx) => tx.customers.insert({ name, email })));
    } catch (error) {
      if (!(error instanceof AnankeError && error.code === "Conflict")) throw error;
    }
  }
  return ok(created);
};

export default handler;
