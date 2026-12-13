// Generates client.ts: a typed client for frontends. It imports only types, so a frontend needs
// nothing from the runtime.
import type { EndpointDecl } from "../ast.ts";
import { type Handled, indent, type Model } from "./model.ts";
import { typeName } from "./naming.ts";
import { GENERATED_HEADER } from "./source.ts";

const CLIENT = `export type ClientOptions = {
  /** Where the API is, for example \`https://api.example.com\`. */
  baseUrl: string;
  /** Gives the token of the signed-in user, or null. Called before every request. */
  token?: () => string | null | Promise<string | null>;
  /** Replaces the global \`fetch\`, for example to add headers. */
  fetch?: (request: Request) => Response | Promise<Response>;
};

/** Errors that every endpoint can answer with, besides the ones it declares. */
export type CommonError =
  | "NotAuthenticated"
  | "Forbidden"
  | "NotFound"
  | "Conflict"
  | "InvalidInput"
  | "Internal";

export type Failure<E extends string> = {
  ok: false;
  status: number;
  error: E | CommonError;
  message: string;
  /** What is wrong with the input, when the error is \`InvalidInput\`. */
  issues?: { path: string; message: string }[];
};

export type Result<T, E extends string = never> = { ok: true; value: T } | Failure<E>;

/** Values in a URL are text: strings as they are, everything else as JSON. */
const toText = (value: unknown): string =>
  typeof value === "string" ? value : JSON.stringify(value);

function createRequest(
  baseUrl: string,
  method: string,
  path: string,
  input: Record<string, unknown>,
  token: string | null,
): Request {
  const rest = new Map(Object.entries(input).filter(([, value]) => value !== undefined));
  const filled = path.replace(/:([a-z][a-z0-9_]*)/g, (_, name: string) => {
    const text = toText(rest.get(name));
    rest.delete(name);
    // A URL cannot contain these: it would lead to another endpoint.
    if (["", ".", ".."].includes(text)) throw new Error(\`\${name} cannot be "\${text}"\`);
    return encodeURIComponent(text);
  });
  const url = new URL(baseUrl.replace(/\\/+$/, "") + filled);
  const headers = new Headers(token === null ? {} : { authorization: \`Bearer \${token}\` });
  if (method === "GET" || method === "DELETE") {
    for (const [name, value] of rest) {
      if (value !== null) url.searchParams.set(name, toText(value));
    }
    return new Request(url, { method, headers });
  }
  headers.set("content-type", "application/json");
  return new Request(url, { method, headers, body: JSON.stringify(Object.fromEntries(rest)) });
}

/**
 * Every endpoint as a function. Errors that the API answers with are in the result. A function
 * only throws when there is no answer from the API, for example without a connection.
 */
export function createClient(options: ClientOptions) {
  const call = async <T, E extends string = never>(
    method: string,
    path: string,
    input: Record<string, unknown>,
  ): Promise<Result<T, E>> => {
    const token = (await options.token?.()) ?? null;
    const request = createRequest(options.baseUrl, method, path, input, token);
    const response = await (options.fetch ?? fetch)(request);
    const { status } = response;
    const text = await response.text();
    if (!response.headers.get("content-type")?.startsWith("application/json")) {
      throw new Error(\`\${method} \${path}: expected JSON, got status \${status}\`);
    }
    // The API validates its output, so the value has the declared type.
    const body = JSON.parse(text);
    if (response.ok) return { ok: true, value: body };
    // For example from a proxy in front of the API.
    if (typeof body?.error !== "string") {
      throw new Error(\`\${method} \${path}: the API did not answer, got status \${status}\`);
    }
    return { ok: false, status, ...body };
  };
`;

export function generateClient({ endpoints }: Model): string {
  const functions = endpoints.map(clientFunction).join("");
  const typesImport =
    endpoints.length === 0
      ? ""
      : 'import type { z } from "zod";\nimport type * as types from "./types.ts";\n\n';
  return `${GENERATED_HEADER}
${typesImport}${CLIENT}
  return {
${indent(functions, 4)}  };
}
`;
}

function clientFunction({ decl, comment }: Handled<EndpointDecl>): string {
  const name = typeName(decl.name.text);
  const errors = decl.errors.map(({ text }) => `"${text}"`).join(" | ");
  const fields = decl.input ?? [];
  const optional = fields.every(({ type }) => type.kind === "ref" && type.name === "Option");
  const parameter =
    fields.length === 0
      ? ""
      : `input: z.input<typeof types.${name}Input>${optional ? " = {}" : ""}`;
  const result = [`types.${name}Output`, ...(errors === "" ? [] : [errors])].join(", ");
  return `${comment}
${decl.name.text}: (${parameter}) =>
  call<${result}>("${decl.method}", "${decl.path.text}", ${fields.length === 0 ? "{}" : "input"}),
`;
}
