// from orders/endpoints.ananke:15
import type { GetOrderHandler } from "../../../generated/context.ts";

// Takes (input, ctx); their types are in generated/context.ts.
const handler: GetOrderHandler = async () => {
  throw new Error("get_order is not implemented");
};

export default handler;
