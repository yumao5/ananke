// Where the files are that are not code. In this repository, the documents are in its root. In the
// published package, which has JavaScript in dist/, scripts/build-package.ts puts them beside it.

export const IS_PUBLISHED = import.meta.url.endsWith(".js");

const PACKAGE = new URL("../", import.meta.url);

/** Has ANANKE.md and docs/. */
export const DOCUMENTS = IS_PUBLISHED ? PACKAGE : new URL("../../", PACKAGE);
/** The project that `anankec init` copies. */
export const TEMPLATE = new URL("template/", PACKAGE);
