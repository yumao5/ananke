// from orders/endpoints.ananke:44
import type { OnPingHandler } from "../../../generated/context.ts";

// Takes (event, ctx); their types are in generated/context.ts.
const handler: OnPingHandler = async () => {
  throw new Error("on_ping is not implemented");
};

export default handler;
