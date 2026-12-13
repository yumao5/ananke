// from stock-keeping/categories.ananke:9
import type { ListCategoriesHandler } from "../../../generated/context.ts";

// Takes (input, ctx); their types are in generated/context.ts.
const handler: ListCategoriesHandler = async () => {
  throw new Error("list_categories is not implemented");
};

export default handler;
