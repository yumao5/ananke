// Reads the command line.
import { parseArgs } from "node:util";

/** The command line is wrong; anankec prints how to use it. */
export class UsageError extends Error {}

const COMMON = {
  json: { type: "boolean" },
  version: { type: "boolean", short: "v" },
  help: { type: "boolean", short: "h" },
} as const;

/** Texts are written as in an .ananke file: `--input "id: Id<Invoice>, note: Option<Text>"`. */
const ADD = {
  module: { type: "string" },
  global: { type: "boolean" },
  policy: { type: "string" },
  public: { type: "boolean" },
  input: { type: "string" },
  output: { type: "string" },
  errors: { type: "string" },
  uses: { type: "string" },
  emits: { type: "string" },
  on: { type: "string" },
} as const;

export type AddOptions = {
  [K in keyof typeof ADD]?: (typeof ADD)[K]["type"] extends "string" ? string : boolean;
};

export function parseArguments(args: string[]) {
  try {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { ...COMMON, agent: { type: "boolean" }, ...ADD },
    });
    const { json, version, help, agent, ...add } = values;
    const [command, ...rest] = positionals;
    const reject = (option: string | undefined) => {
      if (option === undefined) return;
      throw new UsageError(`\`anankec ${command ?? ""}\` has no option --${option}`);
    };
    if (command !== "add") reject(Object.keys(add)[0]);
    if (command !== "docs" && agent === true) reject("agent");
    const options: AddOptions = { ...add };
    return {
      command,
      rest,
      json: json === true,
      version: version === true,
      help: help === true,
      agent: agent === true,
      add: options,
    };
  } catch (error) {
    if (error instanceof UsageError) throw error;
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
}
