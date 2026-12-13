// Tests the packages as a user gets them: `pnpm test:packages`. Works in a new directory outside this
// repository, without links to it:
//
//   node scripts/test-packages.ts              packs both packages and tests these files
//   node scripts/test-packages.ts --published  tests the versions on npm
//
// Not a part of `pnpm verify`, because it installs packages from the network.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { COMPILER_VERSION } from "../packages/compiler/src/index.ts";

const repository = fileURLToPath(new URL("..", import.meta.url));
const { values } = parseArgs({ options: { published: { type: "boolean", default: false } } });
const directory = mkdtempSync(join(tmpdir(), "ananke-packages-"));

function run(cwd: string, command: string, ...args: string[]): string {
  console.log(`$ ${command} ${args.join(" ")}`);
  const { status, stdout, stderr } = spawnSync(command, args, { cwd, encoding: "utf8" });
  if (status !== 0) throw new Error(`It failed:\n${stdout}${stderr}`);
  return stdout;
}

function check(condition: boolean, what: string): void {
  if (!condition) throw new Error(`Not true: ${what}`);
  console.log(`  ${what}`);
}

/** The files to install, or the version on npm. */
function packages(): { compiler: string; runtime: string } {
  if (values.published) return { compiler: COMPILER_VERSION, runtime: COMPILER_VERSION };
  const files = join(directory, "packages");
  mkdirSync(files);
  for (const name of ["compiler", "runtime"]) {
    run(join(repository, "packages", name), "pnpm", "pack", "--pack-destination", files);
  }
  const fileOf = (name: string) => {
    const file = readdirSync(files).find((candidate) => candidate.includes(name));
    if (file === undefined) throw new Error(`There is no package file for ${name}`);
    return `file:${join(files, file)}`;
  };
  return { compiler: fileOf("compiler"), runtime: fileOf("runtime") };
}

/** Starts the application, creates a note and reads it back. */
async function tryServer(app: string): Promise<void> {
  console.log("$ pnpm dev");
  // Its own process group, so that the server behind pnpm stops too.
  const server = spawn("pnpm", ["dev"], {
    cwd: app,
    detached: true,
    env: { ...process.env, PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    let output = "";
    const [, url = "", token = ""] = await new Promise<RegExpExecArray>((resolve, reject) => {
      setTimeout(() => reject(new Error(`The server did not start:\n${output}`)), 60_000).unref();
      server.once("exit", () => reject(new Error(`The server stopped:\n${output}`)));
      server.stdout.on("data", (chunk) => {
        output += chunk;
        const found = /Listening on (http:\S+\d)\.[\s\S]*Token of the Member:\n(\S+)\n/.exec(
          output,
        );
        if (found !== null) resolve(found);
      });
    });
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    const body = JSON.stringify({ text: "First note" });
    const created = await fetch(`${url}/notes`, { method: "POST", headers, body });
    check(created.status === 200, "a note can be created");
    const listed = await (await fetch(`${url}/notes`, { headers })).text();
    check(listed.includes("First note"), "it can be read back");
    check((await fetch(`${url}/notes`)).status === 401, "not without signing in");
  } finally {
    if (server.pid !== undefined && server.exitCode === null) process.kill(-server.pid);
  }
}

try {
  const { compiler, runtime } = packages();
  const tool = join(directory, "tool");
  mkdirSync(tool);
  writeFileSync(join(tool, "package.json"), '{ "name": "tool", "private": true }\n');
  // pnpm does not install versions in their first day unless told so.
  const exclude = `minimumReleaseAgeExclude:\n  - "@anankejs/compiler@${COMPILER_VERSION}"\n`;
  writeFileSync(join(tool, "pnpm-workspace.yaml"), values.published ? exclude : "packages: []\n");
  run(tool, "pnpm", "add", `@anankejs/compiler@${compiler}`);
  check(
    run(tool, "pnpm", "exec", "anankec", "--version") === `anankec ${COMPILER_VERSION}\n`,
    `anankec has the version ${COMPILER_VERSION}`,
  );
  run(tool, "pnpm", "exec", "anankec", "init", "../app");

  const app = join(directory, "app");
  const packageFile = readFileSync(join(app, "package.json"), "utf8");
  check(
    packageFile.split(`": "${COMPILER_VERSION}"`).length === 3 &&
      !/link:|workspace:/.test(packageFile),
    "the project uses released versions, without links",
  );
  if (!values.published) {
    const file = join(app, "pnpm-workspace.yaml");
    const overrides = `overrides:\n  "@anankejs/compiler": "${compiler}"\n  "@anankejs/runtime": "${runtime}"\n`;
    writeFileSync(file, `${readFileSync(file, "utf8")}${overrides}`);
  }
  run(app, "pnpm", "install");
  run(app, "pnpm", "verify");
  await tryServer(app);

  const manual = readFileSync(join(repository, "ANANKE.md"), "utf8");
  check(run(app, "pnpm", "exec", "anankec", "docs", "--agent") === manual, "it has the manual");
  check(run(app, "pnpm", "exec", "anankec", "docs", "crud").startsWith("# "), "it has the recipes");
  check(
    run(app, "pnpm", "exec", "anankec", "explain", "L051").includes("anankec build"),
    "it has the error reference",
  );
  const add =
    "add endpoint get_note GET /notes/:id --module notes --policy is_member --output Note";
  run(app, "pnpm", "exec", "anankec", ...add.split(" "), "--input", "id: Id<Note>", "--uses", "db");
  run(app, "pnpm", "exec", "anankec", "check");
  run(app, "pnpm", "exec", "tsc");
  console.log(`\nEverything works, with Node.js ${process.version}.`);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
