// from orders/endpoints.ananke:3
import type { SearchOrdersHandler } from "../../../generated/context.ts";

// Takes (input, ctx); their types are in generated/context.ts.
const handler: SearchOrdersHandler = async () => {
  throw new Error("search_orders is not implemented");
};

export default handler;
