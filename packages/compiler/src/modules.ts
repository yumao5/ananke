// Reads ananke.modules.yaml. Only the one layout from docs/spec.md is accepted, so this is not a YAML
// parser: every line is the `modules:` key, a module, or a list of names.
import type { Name } from "./ast.ts";
import type { Position } from "./diagnostics.ts";

export const MODULES_FILE = "ananke.modules.yaml";
/** The directory under ananke/ for entities and events, which belongs to no single module. */
export const CONTRACTS = "contracts";

export const MODULE_KEYS = ["owns", "consumes", "publishes", "subscribes"] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

export type Module = { name: Name } & Record<ModuleKey, Name[]>;
export type ModuleProblem = { pos: Position; message: string; fix: string };

const EXAMPLE = "modules:\n  billing:\n    owns: [Invoice]\n    consumes: [Customer]";

export function parseModules(text: string): { modules: Module[]; problems: ModuleProblem[] } {
  const modules: Module[] = [];
  const problems: ModuleProblem[] = [];
  let hasRoot = false;
  let module: Module | null = null;
  let keys = new Set<string>();

  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const content = raw.replace(/(^|\s)#.*$/, "").trimEnd();
    if (content === "") continue;
    const indent = content.length - content.trimStart().length;
    const pos = { line: i + 1, col: indent + 1 };
    const fail = (message: string, fix: string) => problems.push({ pos, message, fix });

    if (!hasRoot) {
      hasRoot = true;
      if (content === "modules:") continue;
      fail("Expected `modules:` as the first line", `Write the file like this:\n${EXAMPLE}`);
      break;
    }

    const moduleName = /^ {2}([a-z][a-z0-9_-]*):$/.exec(content)?.[1];
    if (moduleName !== undefined) {
      module = {
        name: { text: moduleName, pos },
        owns: [],
        consumes: [],
        publishes: [],
        subscribes: [],
      };
      modules.push(module);
      keys = new Set();
      continue;
    }

    const list = /^ {4}([a-z]+): *\[(.*)\]$/.exec(content);
    const key = MODULE_KEYS.find((candidate) => candidate === list?.[1]);
    const items = list?.[2]?.trim() ?? "";
    if (module === null || key === undefined || !/^(\w+( *, *\w+)*)?$/.test(items)) {
      fail(
        `Expected a module such as \`billing:\` after 2 spaces, or ${MODULE_KEYS.map((k) => `\`${k}\``).join(", ")} with a list in brackets after 4 spaces`,
        `Write the file like this:\n${EXAMPLE}`,
      );
      continue;
    }
    if (keys.has(key)) {
      fail(
        `\`${key}\` is listed twice in the module \`${module.name.text}\``,
        `Put all names in the first \`${key}\` and remove this line`,
      );
      continue;
    }
    keys.add(key);
    const start = content.indexOf("[") + 1;
    for (const match of content.slice(start).matchAll(/\w+/g)) {
      const col = start + match.index + 1;
      module[key].push({ text: match[0], pos: { line: i + 1, col } });
    }
  }
  return { modules, problems };
}

/** `billing` for `ananke/billing/invoices.ananke`, or null for a file directly in ananke/. */
export function moduleOf(file: string): string | null {
  const [, module, ...rest] = file.split("/");
  return module === undefined || rest.length === 0 ? null : module;
}

/** The text of the file with an empty module at the end. */
export function addModule(text: string | null, name: string): string {
  const before = text === null || text.trim() === "" ? "modules:" : text.trimEnd();
  return `${before}\n  ${name}:\n`;
}

/** The text of the file with a name added to a list. Keeps comments and layout. */
export function addToModule(text: string, module: string, key: ModuleKey, name: string): string {
  const lines = text.trimEnd().split("\n");
  const found = parseModules(text).modules.find((candidate) => candidate.name.text === module);
  if (found === undefined) throw new Error(`There is no module ${module}`);
  const start = found.name.pos.line; // the index of the line after the name
  const next = lines.findIndex((line, i) => i >= start && /^ {2}[a-z]/.test(line));
  const end = next === -1 ? lines.length : next;
  const keyOf = (line: string) => /^ {4}([a-z]+):/.exec(line)?.[1];

  const existing = lines.findIndex((line, i) => i >= start && i < end && keyOf(line) === key);
  if (existing !== -1) {
    lines[existing] = (lines[existing] ?? "").replace(/\[(.*?)\]/, (_, items: string) =>
      items.trim() === "" ? `[${name}]` : `[${items.trim()}, ${name}]`,
    );
  } else {
    // After the last list that comes earlier in the usual order.
    const earlier = MODULE_KEYS.slice(0, MODULE_KEYS.indexOf(key));
    const after = lines.findLastIndex(
      (line, i) => i >= start && i < end && earlier.some((other) => other === keyOf(line)),
    );
    lines.splice(after === -1 ? start : after + 1, 0, `    ${key}: [${name}]`);
  }
  return `${lines.join("\n")}\n`;
}
