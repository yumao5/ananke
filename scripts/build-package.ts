// Builds one of the packages for publishing. Runs before `pnpm pack` and `pnpm publish`, in the
// directory of the package; everything else in this repository runs from source.
//
// dist/ has the JavaScript and the types. publishConfig in package.json makes the published package
// use them in the place of src/.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, rmSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("..", import.meta.url));
const directory = resolve(".");
const name = basename(directory);
if (directory !== join(repository, "packages", name)) {
  throw new Error("Run this in the directory of a package");
}

/** What the published compiler reads, from the root of the repository. See src/assets.ts. */
const DOCUMENTS = name === "compiler" ? ["ANANKE.md", "docs/errors.md", "docs/recipes"] : [];

for (const path of ["dist", ...(name === "compiler" ? ["ANANKE.md", "docs"] : [])]) {
  rmSync(join(directory, path), { recursive: true, force: true });
}
const tsc = join(repository, "node_modules/.bin/tsc");
const { status } = spawnSync(tsc, ["-p", "tsconfig.build.json"], {
  cwd: directory,
  stdio: ["ignore", 2, 2],
});
if (status !== 0) throw new Error(`The build of ${name} failed`);
for (const path of DOCUMENTS) {
  cpSync(join(repository, path), join(directory, path), { recursive: true });
}
const license = join(repository, "LICENSE");
if (existsSync(license)) cpSync(license, join(directory, "LICENSE"));
