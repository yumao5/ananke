// from orders/endpoints.ananke:8
import type { MeHandler } from "../../../generated/context.ts";

// Takes (input, ctx); their types are in generated/context.ts.
const handler: MeHandler = async () => {
  throw new Error("me is not implemented");
};

export default handler;
