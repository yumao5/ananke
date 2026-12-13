// from orders/endpoints.ananke:38
import type { PingHandler } from "../../../generated/context.ts";

// Takes (input, ctx); their types are in generated/context.ts.
const handler: PingHandler = async () => {
  throw new Error("ping is not implemented");
};

export default handler;
