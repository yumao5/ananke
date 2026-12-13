// `anankec init`: copies template/ into a new project. The caller then builds it.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { IS_PUBLISHED, TEMPLATE } from "../assets.ts";
import { COMPILER_VERSION } from "../index.ts";
import { ProjectError } from "../project.ts";
import { AGENT_FILES } from "./agents.ts";

/** The repository that this compiler runs from, unless it is the published package. */
const CHECKOUT = fileURLToPath(new URL("../../../..", import.meta.url));

export const WORKSPACE = `# esbuild (used by drizzle-kit) works without its install script.
allowBuilds:
  esbuild: false
minimumReleaseAgeExclude:
  - hono@5.0.2
`;
/** pnpm does not install a version in its first day. This one was just chosen by a person. */
const PUBLISHED_WORKSPACE = `${WORKSPACE}${["compiler", "runtime"]
  .map((name) => `  - "@anankejs/${name}@${COMPILER_VERSION}"\n`)
  .join("")}`;
// Not a file of the template, where git would apply it and npm would rename it.
const GITIGNORE = "node_modules/\n";

/** Writes the files of a new project and returns their paths. */
export function createProject(root: string): string[] {
  const template = fileURLToPath(TEMPLATE);
  const files = new Map(
    readdirSync(template, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .map((path) => [relative(template, path), readFileSync(path, "utf8")] as const),
  );
  const taken = [...files.keys(), "ananke", "generated", "ananke.lock"].filter((path) =>
    existsSync(join(root, path)),
  );
  if (taken.length > 0) {
    throw new ProjectError(
      `${root} already has ${taken.join(", ")}. Run \`anankec init\` in a new directory`,
    );
  }

  mkdirSync(root, { recursive: true });
  const { packageFile, isInWorkspace } = describePackage(
    files.get("package.json") ?? "",
    realpathSync(root),
  );
  files.set("package.json", packageFile);
  if (!isInWorkspace && !existsSync(join(root, "pnpm-workspace.yaml"))) {
    files.set("pnpm-workspace.yaml", IS_PUBLISHED ? PUBLISHED_WORKSPACE : WORKSPACE);
  }
  // A repository may already have these; the project works without them.
  for (const [path, text] of [[".gitignore", GITIGNORE] as const, ...AGENT_FILES]) {
    if (!existsSync(join(root, path))) files.set(path, text);
  }
  for (const [path, text] of files) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return [...files.keys()].sort();
}

/**
 * Names the package, and the Ananke packages that it uses: from a published compiler those of the same
 * version, from this repository the ones in it.
 */
export function describePackage(template: string, root: string) {
  const checkout = IS_PUBLISHED ? null : realpathSync(CHECKOUT);
  const isInWorkspace = checkout !== null && dirname(root) === join(checkout, "examples");
  const versionOf = (name: string) => {
    if (checkout === null) return COMPILER_VERSION;
    if (isInWorkspace) return "workspace:*";
    return `link:${relative(root, join(checkout, "packages", name)).replaceAll("\\", "/")}`;
  };
  const name = basename(root)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const content = JSON.parse(template);
  content.name = name === "" ? "app" : name;
  content.dependencies["@anankejs/runtime"] = versionOf("runtime");
  content.devDependencies["@anankejs/compiler"] = versionOf("compiler");
  return { packageFile: `${JSON.stringify(content, null, 2)}\n`, isInWorkspace };
}
