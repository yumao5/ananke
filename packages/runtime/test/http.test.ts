import { beforeAll, describe, expect, test } from "vitest";
import { z } from "zod";
import { err, ok, type Result } from "../src/index.ts";
import { createDevAuth, createServer, type EndpointDefinition } from "../src/server.ts";
import { createTestRequest } from "../src/testing.ts";
import { amount, createTestApp, type Events, type TestScope, tables } from "./setup.ts";

let app: Awaited<ReturnType<typeof createTestApp>>;
let tenant: Awaited<ReturnType<typeof app.createTenant>>;
let token = "";
const auth = createDevAuth({ secret: "x".repeat(32), roles: ["Owner", "Member"] });

beforeAll(async () => {
  app = await createTestApp();
  tenant = await app.createTenant();
  token = await auth.sign({ tenantId: tenant.tenantId, userId: tenant.userId, role: "Owner" });
});

const newServer = () => {
  app.logged.length = 0;
  const logger = {
    error: (message: string, details: Record<string, unknown>) =>
      app.logged.push({ message, details }),
  };
  return createServer<"Owner" | "Member", Events>({
    database: app.database,
    auth,
    bus: app.bus,
    logger,
  });
};
const read = async (response: Response) => [response.status, await response.json()];

const Input = z.object({
  id: z.string(),
  count: z.int32(),
  flag: z.boolean(),
  tags: z.array(z.string()),
  note: z.string().nullable().default(null),
});

describe("input", () => {
  const echo = (method: EndpointDefinition["method"]) => {
    const definition = { method, path: "/x/:id", input: Input, output: Input, errors: [] };
    const server = newServer();
    server.publicEndpoint(definition, {}, async (input) => ok(input));
    return { definition, app: server.app };
  };
  const input = { id: "a/b ?é", count: 5, flag: false, tags: ["1", "x y"], note: "12" };

  test.each(["GET", "DELETE", "POST", "PUT", "PATCH"] as const)(
    "%s gets every value back as it was sent",
    async (method) => {
      const { definition, app } = echo(method);
      for (const value of [input, { ...input, note: null }]) {
        const response = await app.request(createTestRequest(definition, value, null));
        expect(await read(response)).toEqual([200, value]);
      }
    },
  );

  test("GET and DELETE read the query string, where text that looks like JSON stays text", async () => {
    const url = "/x/7?count=5&flag=true&tags=%5B%5D&note=true";
    for (const method of ["GET", "DELETE"] as const) {
      const response = await echo(method).app.request(url, { method });
      const expected = { id: "7", count: 5, flag: true, tags: [], note: "true" };
      expect(await read(response)).toEqual([200, expected]);
    }
  });

  test("the path wins over the body, and unknown fields are dropped", async () => {
    const body = JSON.stringify({ ...input, id: "other", extra: 1 });
    const response = await echo("POST").app.request("/x/mine", { method: "POST", body });
    expect(await read(response)).toEqual([200, { ...input, id: "mine" }]);
  });

  test.each([
    ["{", ""],
    ["[]", ""],
    ["null", ""],
    ['"text"', ""],
    [JSON.stringify({ ...input, count: "5" }), "count"],
    [JSON.stringify({ ...input, tags: [1] }), "tags.0"],
  ])("body %s is invalid at %j", async (body, path) => {
    const response = await echo("POST").app.request("/x/1", { method: "POST", body });
    expect(await read(response)).toEqual([
      422,
      {
        error: "InvalidInput",
        message: "The input is not valid",
        issues: [{ path, message: expect.any(String) }],
      },
    ]);
  });
});

describe("results", () => {
  /** Runs a handler that has tables and may return the error Taken. */
  const run = async (
    handler: (db: TestScope["db"], emit: TestScope["emit"]) => Promise<Result<unknown, string>>,
    authorization = `Bearer ${token}`,
  ) => {
    const definition = {
      method: "POST",
      path: "/run",
      policy: ({ role }: { role: string }) => role === "Owner",
      input: z.object({}),
      output: z.object({ name: z.string() }),
      errors: ["Taken", "NotFound"],
    } as const;
    const server = newServer();
    server.endpoint(definition, tables, async (_input, { db, emit }) => {
      const result = await handler(db, emit);
      // JSON.parse returns `any`, so that a test can return what the types forbid.
      return result.ok ? ok(JSON.parse(JSON.stringify(result.value))) : result;
    });
    return read(await server.app.request("/run", { method: "POST", headers: { authorization } }));
  };
  const customer = (name: string) => ({ name, email: `${name}@example.com` });
  const exists = async (name: string) =>
    app.run(
      tenant.actor,
      async ({ db }) => (await db.customers.select({ where: { name } })).length,
    );

  test("only declared fields of the output are sent", async () => {
    expect(await run(async () => ok({ name: "x", secret: 1 }))).toEqual([200, { name: "x" }]);
  });

  test("declared errors are 404 or 409", async () => {
    expect(await run(async () => err("Taken"))).toEqual([
      409,
      { error: "Taken", message: "Taken" },
    ]);
    expect(await run(async () => err("NotFound"))).toMatchObject([404, { error: "NotFound" }]);
  });

  const internal = [500, { error: "Internal", message: "Something went wrong" }];

  test("a wrong output is a 500 that is logged and saves nothing", async () => {
    const result = await run(async (db) => {
      await db.customers.insert(customer("WrongOutput"));
      return ok({ name: 1 });
    });
    expect(result).toEqual(internal);
    expect(await exists("WrongOutput")).toBe(0);
    expect(app.logged).toMatchObject([
      { message: "Request failed", details: { method: "POST", path: "/run" } },
    ]);
  });

  test("so is an error that is not declared", async () => {
    const result = await run(async (db) => {
      await db.customers.insert(customer("Undeclared"));
      return err("Oops");
    });
    expect(result).toEqual(internal);
    expect(await exists("Undeclared")).toBe(0);
  });

  test("an exception does not reach the caller", async () => {
    const result = await run(async () => {
      throw new Error("password=123");
    });
    expect(result).toEqual(internal);
    expect(app.logged).toHaveLength(1);
  });

  test("database errors keep their status and are not logged", async () => {
    const reference = { customer: crypto.randomUUID(), amount };
    const result = await run(async (db) => ok(await db.invoices.insert(reference)));
    expect(result).toMatchObject([404, { error: "NotFound" }]);
    expect(app.logged).toEqual([]);
  });

  test("401 and 403 come before the handler", async () => {
    const unreachable = async () => {
      throw new Error("reached");
    };
    expect(await run(unreachable, "Bearer nonsense")).toMatchObject([401, {}]);
    const { tenantId, userId } = tenant;
    const member = await auth.sign({ tenantId, userId, role: "Member" });
    expect(await run(unreachable, `Bearer ${member}`)).toMatchObject([403, {}]);
    expect(app.logged).toEqual([]);
  });

  test("an unknown path is a 404 in the same format", async () => {
    const response = await newServer().app.request("/nothing");
    expect(await read(response)).toEqual([404, { error: "NotFound", message: "No such endpoint" }]);
  });
});
