// Files with hashes: ananke.lock for the contracts (L050), generated/manifest.json for the generated
// code (L051). Hashes show that something changed, not who changed it: whoever can edit a file can
// also update its hash. Approval by a person happens on GitHub, through CODEOWNERS.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Diagnostic } from "./diagnostics.ts";
import { CONTRACTS } from "./modules.ts";
import type { Source } from "./project.ts";

export const LOCK_FILE = "ananke.lock";
export const MANIFEST = "generated/manifest.json";

/** Git may check files out with Windows line endings; that is not a change. */
const normalize = (text: string): string => text.replaceAll("\r\n", "\n");

function hash(text: string): string {
  return `sha256-${createHash("sha256").update(normalize(text)).digest("hex")}`;
}

function hashFile(entries: Iterable<readonly [string, string]>): string {
  const files = Object.fromEntries(
    [...entries]
      .map(([path, text]) => [path, hash(text)] as const)
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  return `${JSON.stringify({ files }, null, 2)}\n`;
}

/** The hashes by path, or null when the text is not such a file, for example after a bad merge. */
function parseHashFile(text: string): Map<string, string> | null {
  try {
    const { files } = JSON.parse(text);
    const entries = Object.entries(files);
    const hashes = entries.flatMap(([path, value]) =>
      typeof value === "string" ? [[path, value] as const] : [],
    );
    return hashes.length === entries.length ? new Map(hashes) : null;
  } catch {
    return null;
  }
}

const problem = (code: string, file: string, message: string, fix: string): Diagnostic => ({
  code,
  severity: "error",
  file,
  line: 1,
  col: 1,
  symbol: "",
  message,
  fix,
});

/** Content of ananke.lock for these sources. */
export function lockContracts(sources: readonly Source[]): string {
  return hashFile(contractsOf(sources));
}

function contractsOf(sources: readonly Source[]): Map<string, string> {
  return new Map(
    sources
      .filter(({ file }) => file.startsWith(`ananke/${CONTRACTS}/`))
      .map(({ file, bytes }) => [file, new TextDecoder().decode(bytes)]),
  );
}

/** The contracts that differ from the lock, with what happened to them. */
export function changedContracts(
  root: string,
  sources: readonly Source[],
): { file: string; change: string }[] {
  const contracts = contractsOf(sources);
  const path = join(root, LOCK_FILE);
  const locked = existsSync(path) ? parseHashFile(readFileSync(path, "utf8")) : new Map();
  if (locked === null) return [{ file: LOCK_FILE, change: "is not a valid lock file" }];
  return [
    ...[...contracts].flatMap(([file, text]) => {
      if (!locked.has(file)) return [{ file, change: "is new" }];
      return locked.get(file) === hash(text) ? [] : [{ file, change: "has changed" }];
    }),
    ...[...locked.keys()]
      .filter((file) => !contracts.has(file))
      .map((file) => ({ file, change: "has been removed" })),
  ];
}

/** L050 */
export function checkContracts(root: string, sources: readonly Source[]): Diagnostic[] {
  return changedContracts(root, sources).map(({ file, change }) =>
    problem(
      "L050",
      file,
      `${file} ${change}, and ${LOCK_FILE} does not have this change`,
      "Undo the change. If it is intended, run `anankec contract accept` and ask a person to review the contract and ananke.lock",
    ),
  );
}

/** Adds the manifest, which has the hashes of all other generated files. */
export function withManifest(generated: ReadonlyMap<string, string>): Map<string, string> {
  return new Map([...generated, [MANIFEST, hashFile(generated)]]);
}

/** Whether anankec writes a file with this path: one in generated/, or the MODULE.md of a module. */
function isOutputPath(path: string): boolean {
  const segments = path.split("/");
  if (path.includes("\\") || segments.some((name) => ["", ".", ".."].includes(name))) return false;
  const [first, , last] = segments;
  return first === "generated"
    ? segments.length > 1
    : first === "ananke" && segments.length === 3 && last === "MODULE.md";
}

/** Whether this is a file that is in the project itself, and not behind a symbolic link. */
function isOwnFile(root: string, path: string): boolean {
  let current = root;
  for (const name of path.split("/")) {
    current = join(current, name);
    if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink() !== false) return false;
  }
  return lstatSync(current).isFile();
}

/** The MODULE.md files in ananke/, also in a directory that is not a module any more. */
function moduleNotes(root: string): string[] {
  const directory = join(root, "ananke");
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .map((name) => `ananke/${name}/MODULE.md`)
    .filter((path) => existsSync(join(root, path)));
}

/** Paths of all files in the places that anankec writes, except hidden ones such as .DS_Store. */
function filesOnDisk(root: string): string[] {
  const directory = join(root, "generated");
  const notes = moduleNotes(root);
  if (!existsSync(directory)) return notes;
  const inGenerated = readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) =>
      join(entry.parentPath, entry.name)
        .slice(root.length + 1)
        .replaceAll("\\", "/"),
    );
  return [...inGenerated, ...notes].sort();
}

function readManifest(root: string): Map<string, string> {
  const path = join(root, MANIFEST);
  return (existsSync(path) ? parseHashFile(readFileSync(path, "utf8")) : null) ?? new Map();
}

/**
 * Files of an earlier build that the new one does not have: those that can be removed, and errors
 * for those that were edited since. The manifest is only a file, so its paths are not trusted.
 */
export function staleFiles(
  root: string,
  generated: ReadonlyMap<string, string>,
): { unchanged: string[]; edited: Diagnostic[] } {
  const unchanged: string[] = [];
  const edited: Diagnostic[] = [];
  for (const [path, expected] of readManifest(root)) {
    if (generated.has(path) || !isOutputPath(path) || !existsSync(join(root, path))) continue;
    if (!isOwnFile(root, path)) {
      if (!lstatSync(join(root, path)).isDirectory()) edited.push(notGenerated(path));
    } else if (hash(readFileSync(join(root, path), "utf8")) === expected) {
      unchanged.push(path);
    } else {
      edited.push(notGenerated(path));
    }
  }
  return { unchanged, edited };
}

const notGenerated = (path: string): Diagnostic =>
  problem(
    "L051",
    path,
    `${path} is not a file that anankec generates from the current declarations, or it was edited since`,
    path.startsWith("generated/")
      ? "Move the file out of generated/, for example to src/, or delete it if you do not need the changes"
      : "Move the file out of ananke/, for example to docs/, or delete it if you do not need the changes",
  );

/**
 * L051. Compares with what a build would write now, so that a forgotten build is found too. The
 * manifest only tells the two apart: a file that still has its hash was not edited.
 */
export function checkGenerated(root: string, generated: ReadonlyMap<string, string>): Diagnostic[] {
  const manifest = readManifest(root);
  const onDisk = filesOnDisk(root);
  const edited: Diagnostic[] = [];
  let outdated = onDisk.length === 0;
  for (const path of onDisk) {
    const text = readFileSync(join(root, path), "utf8");
    const expected = generated.get(path);
    if (expected !== undefined && normalize(text) === expected) continue;
    // The manifest cannot have its own hash; it changes with the other files.
    if (path === MANIFEST || manifest.get(path) === hash(text)) {
      outdated = true;
      continue;
    }
    edited.push(
      expected === undefined
        ? notGenerated(path)
        : problem(
            "L051",
            path,
            `${path} was edited by hand`,
            "Change the .ananke files or the handlers instead, then run `anankec build` to restore this file",
          ),
    );
  }
  if (edited.length > 0) return edited;
  if (!outdated && [...generated.keys()].every((path) => onDisk.includes(path))) return [];
  return [
    problem("L051", MANIFEST, "generated/ does not match the declarations", "Run `anankec build`"),
  ];
}
