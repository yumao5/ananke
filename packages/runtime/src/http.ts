// Runs endpoints. Every request goes through the same steps, in this order: authenticate, read and
// validate the input, check the policy, call the handler, validate the output.
import { Hono } from "hono";
import type { z } from "zod";
import type { AuthAdapter, Identity } from "./auth.ts";
import { AnankeError, declaredErrorStatus } from "./errors.ts";
import type { Logger } from "./events.ts";
import { consoleLogger, type EventBus, type EventEnvelope, type EventMap } from "./events.ts";
import { ok, type Result } from "./result.ts";
import { runInScope, type Scope, type ScopedDb } from "./scope.ts";
import type { Database, Tables } from "./scoped-db.ts";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** An endpoint as declared in Ananke. */
export type EndpointDefinition<
  Input extends z.ZodObject = z.ZodObject,
  Output extends z.ZodType = z.ZodType,
> = {
  method: HttpMethod;
  path: string;
  input: Input;
  output: Output;
  /** Names of the errors the handler may return. */
  errors: readonly string[];
};

export type ProtectedEndpointDefinition<
  Role extends string,
  Input extends z.ZodObject = z.ZodObject,
  Output extends z.ZodType = z.ZodType,
> = EndpointDefinition<Input, Output> & { policy: (user: { role: Role }) => boolean };

export type ServerOptions<Role extends string, Events extends EventMap> = {
  database: Database;
  auth: AuthAdapter<Role>;
  bus: EventBus<Events>;
  /** Receives unexpected errors, which callers only see as a 500. */
  logger?: Logger;
};

/** Body of every response that is not a success. */
export type ErrorBody = {
  /** A declared error, or one of the codes of AnankeError. */
  error: string;
  message: string;
  /** What is wrong with the input, when the error is `InvalidInput`. */
  issues?: { path: string; message: string }[];
};

export function createServer<Role extends string, Events extends EventMap>(
  options: ServerOptions<Role, Events>,
) {
  const { database, auth, bus, logger = consoleLogger } = options;
  const app = new Hono();
  app.notFound(() => errorResponse(404, { error: "NotFound", message: "No such endpoint" }));

  const route = (
    { method, path }: EndpointDefinition,
    respond: (request: RequestParts) => Promise<Response>,
  ): void => {
    app.on(method, path, async (c) => {
      try {
        return await respond({
          request: c.req.raw,
          params: c.req.param(),
          query: c.req.query(),
        });
      } catch (error) {
        const known =
          error instanceof AnankeError
            ? error
            : new AnankeError("Internal", "Something went wrong");
        if (known.status >= 500) logger.error("Request failed", { method, path, error });
        return errorResponse(known.status, { error: known.code, message: known.message });
      }
    });
  };

  return {
    app,

    /** Adds an endpoint that needs a signed-in user whom the policy allows. */
    endpoint<T extends Tables, Input extends z.ZodObject, Output extends z.ZodType>(
      definition: ProtectedEndpointDefinition<Role, Input, Output>,
      tables: T,
      handler: (
        input: z.output<Input>,
        scope: Scope<T, Events> & { user: Identity<Role> },
      ) => Promise<Result<z.output<Output>, string>>,
    ): void {
      route(definition, async (parts) => {
        const user = await auth.authenticate(parts.request);
        if (user === null)
          throw new AnankeError("NotAuthenticated", "Sign in to use this endpoint");
        const input = await readInput(definition, parts);
        if (input instanceof Response) return input;
        if (!definition.policy(user)) {
          throw new AnankeError("Forbidden", "Your role may not use this endpoint");
        }
        const actor = { tenantId: user.tenantId, actorId: user.userId };
        const result = await runInScope({ database, tables, actor, bus }, async (scope) =>
          checkResult(definition, await handler(input.data, { ...scope, user })),
        );
        return resultResponse(result);
      });
    },

    /** Adds an endpoint that anyone can use. It has no tenant, so `tables` must be global ones. */
    publicEndpoint<T extends Tables, Input extends z.ZodObject, Output extends z.ZodType>(
      definition: EndpointDefinition<Input, Output>,
      tables: T,
      handler: (
        input: z.output<Input>,
        scope: { db: ScopedDb<T> },
      ) => Promise<Result<z.output<Output>, string>>,
    ): void {
      route(definition, async (parts) => {
        const input = await readInput(definition, parts);
        if (input instanceof Response) return input;
        const result = await runInScope({ database, tables, actor: null, bus }, async ({ db }) =>
          checkResult(definition, await handler(input.data, { db })),
        );
        return resultResponse(result);
      });
    },
  };
}

/** Registers a listener. It runs in the tenant of the request that emitted the event. */
export function listen<T extends Tables, Events extends EventMap, E extends keyof Events & string>(
  { database, bus }: { database: Database; bus: EventBus<Events> },
  event: E,
  name: string,
  tables: T,
  handler: (event: EventEnvelope<Events[E]>, scope: { db: ScopedDb<T> }) => Promise<void>,
): void {
  bus.on(event, name, (envelope) =>
    runInScope({ database, tables, actor: envelope, bus }, ({ db }) => handler(envelope, { db })),
  );
}

type TextValues = Record<string, string | undefined>;

type RequestParts = {
  request: Request;
  params: TextValues;
  query: TextValues;
};

/** Path parameters, together with the query string for GET and DELETE, and the JSON body otherwise. */
async function readInput<Input extends z.ZodObject>(
  { method, input: schema }: EndpointDefinition<Input>,
  { request, params, query }: RequestParts,
): Promise<{ data: z.output<Input> } | Response> {
  let rest: Record<string, unknown> = {};
  if (method === "GET" || method === "DELETE") {
    rest = decodeText(schema, query);
  } else {
    const text = await request.text();
    const body = text === "" ? {} : parseJson(text);
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return invalidInput([{ path: "", message: "The body must be a JSON object" }]);
    }
    rest = { ...body };
  }
  const result = schema.safeParse({ ...rest, ...decodeText(schema, params) });
  if (result.success) return { data: result.data };
  return invalidInput(
    result.error.issues.map(({ path, message }) => ({ path: path.join("."), message })),
  );
}

/**
 * Values in a URL are text. A field that accepts text gets it as it is; for other fields, such as
 * Int, Bool, Money and List<T>, the text is JSON.
 */
function decodeText(schema: z.ZodObject, values: TextValues): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(values).flatMap(([name, text]) => {
      if (text === undefined) return [];
      const field = Object.hasOwn(schema.shape, name) ? schema.shape[name] : undefined;
      const isText = field === undefined || field.safeParse(text).success;
      return [[name, isText ? text : (parseJson(text) ?? text)]];
    }),
  );
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Validates what a handler returned. Runs before the commit, so that a request that ends in an
 * error has not saved anything. Fields that the output does not declare are dropped.
 */
function checkResult<Output extends z.ZodType>(
  { output, errors }: EndpointDefinition<z.ZodObject, Output>,
  result: Result<z.output<Output>, string>,
): Result<z.output<Output>, string> {
  if (!result.ok) {
    if (errors.includes(result.error)) return result;
    throw new Error(`The handler returned the error "${result.error}", which is not declared`);
  }
  const checked = output.safeParse(result.value);
  if (checked.success) return ok(checked.data);
  throw new Error("The handler returned a value that does not match the output", {
    cause: checked.error,
  });
}

function resultResponse(result: Result<unknown, string>): Response {
  if (result.ok) return Response.json(result.value);
  const { error } = result;
  return errorResponse(declaredErrorStatus(error), { error, message: error });
}

function invalidInput(issues: NonNullable<ErrorBody["issues"]>): Response {
  const { code, status, message } = new AnankeError("InvalidInput", "The input is not valid");
  return errorResponse(status, { error: code, message, issues });
}

function errorResponse(status: number, body: ErrorBody): Response {
  return Response.json(body, { status });
}
