// from stock-keeping/categories.ananke:2
import type { AddCategoryHandler } from "../../../generated/context.ts";

// Takes (input, ctx); their types are in generated/context.ts.
const handler: AddCategoryHandler = async () => {
  throw new Error("add_category is not implemented");
};

export default handler;
