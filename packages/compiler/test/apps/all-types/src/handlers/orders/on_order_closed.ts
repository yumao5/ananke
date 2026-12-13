// from orders/endpoints.ananke:43
import type { OnOrderClosedHandler } from "../../../generated/context.ts";

// Takes (event, ctx); their types are in generated/context.ts.
const handler: OnOrderClosedHandler = async () => {
  throw new Error("on_order_closed is not implemented");
};

export default handler;
