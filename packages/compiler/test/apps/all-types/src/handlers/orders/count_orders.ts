// from orders/endpoints.ananke:21
import type { CountOrdersHandler } from "../../../generated/context.ts";

// Takes (input, ctx); their types are in generated/context.ts.
const handler: CountOrdersHandler = async () => {
  throw new Error("count_orders is not implemented");
};

export default handler;
