// The generated client against the generated application, without a network.
import type { AnankeErrorCode } from "@anankejs/runtime";
import { createDevAuth, createEventBus, type Identity } from "@anankejs/runtime/server";
import { createTestDatabase, createTestServices } from "@anankejs/runtime/testing";
import { beforeAll, describe, expect, expectTypeOf, test } from "vitest";
import * as all from "./apps/all-types/generated/client.ts";
import type { Handlers } from "./apps/all-types/generated/context.ts";
import { createApp as createAllTypes } from "./apps/all-types/generated/routes.ts";
import * as allSchema from "./apps/all-types/generated/schema.ts";
import type * as allTypes from "./apps/all-types/generated/types.ts";
import { type CommonError, createClient, type Result } from "./apps/invoicing/generated/client.ts";
import type { Events } from "./apps/invoicing/generated/events.ts";
import type { Role } from "./apps/invoicing/generated/policies.ts";
import { createApp } from "./apps/invoicing/generated/routes.ts";
import * as schema from "./apps/invoicing/generated/schema.ts";
import type * as types from "./apps/invoicing/generated/types.ts";

const baseUrl = "http://localhost";
const logger = { error: () => {} };

describe("types", () => {
  type Client = ReturnType<typeof createClient>;
  type AllClient = ReturnType<typeof all.createClient>;

  test("there is one function per endpoint", () => {
    expectTypeOf<keyof Client>().toEqualTypeOf<"send_invoice" | "list_plans" | "mark_paid">();
  });

  test("input, output and errors are those of the declaration", () => {
    expectTypeOf<Parameters<Client["send_invoice"]>>().toEqualTypeOf<[input: { id: string }]>();
    expectTypeOf<Parameters<Client["list_plans"]>>().toEqualTypeOf<[]>();
    expectTypeOf<ReturnType<Client["send_invoice"]>>().toEqualTypeOf<
      Promise<Result<types.Invoice, "NotFound" | "AlreadySent">>
    >();
    expectTypeOf<ReturnType<Client["list_plans"]>>().toEqualTypeOf<Promise<Result<types.Plan[]>>>();
    expectTypeOf<CommonError>().toEqualTypeOf<AnankeErrorCode>();
  });

  test("Option fields can be left out, and the whole input when it has no others", () => {
    expectTypeOf<Parameters<AllClient["search_orders"]>[0]>().toEqualTypeOf<{
      text?: string | null | undefined;
      states: ("Open" | "Closed")[];
      ids: string[];
    }>();
    expectTypeOf<undefined>().toExtend<Parameters<AllClient["list_categories"]>[0]>();
    expectTypeOf<undefined>().not.toExtend<Parameters<AllClient["ping"]>[0]>();
    expectTypeOf<ReturnType<AllClient["me"]>>().toEqualTypeOf<
      Promise<all.Result<allTypes.User | null>>
    >();
  });

  test("the value is only there after a check of ok", () => {
    const value = (result: Result<types.Invoice, "AlreadySent">) => {
      // @ts-expect-error the call may have failed
      result.value;
      return result.ok ? result.value.status : result.error;
    };
    expectTypeOf(value).returns.toEqualTypeOf<
      "Draft" | "Sent" | "Paid" | "AlreadySent" | CommonError
    >();
  });
});

describe("the example application", () => {
  const auth = createDevAuth<Role>({
    secret: crypto.randomUUID(),
    roles: ["Owner", "Admin", "Member"],
  });
  let app: ReturnType<typeof createApp>;
  let invoice = "";
  let owner: Identity<Role>;
  const clientFor = (user: Identity<Role> | null) =>
    createClient({
      baseUrl,
      token: () => (user === null ? null : auth.sign(user)),
      fetch: (request) => app.request(request),
    });

  beforeAll(async () => {
    const database = await createTestDatabase(schema);
    const bus = createEventBus<Events>(logger);
    app = createApp({ database, auth, bus, logger, ...createTestServices() });
    const [tenant] = await database.insert(schema.tenants).values({}).returning();
    const tenant_id = tenant?.id ?? "";
    const [user] = await database
      .insert(schema.users)
      .values({ tenant_id, role: "Owner" })
      .returning();
    owner = { tenantId: tenant_id, userId: user?.id ?? "", role: "Owner" };
    const [customer] = await database
      .insert(schema.customers)
      .values({ tenant_id, name: "Ann", email: "ann@example.com" })
      .returning();
    const amount = { minor_units: 1250, currency: "EUR" };
    const [row] = await database
      .insert(schema.invoices)
      .values({ tenant_id, customer: customer?.id ?? "", amount })
      .returning();
    invoice = row?.id ?? "";
  });

  test("a success, then the declared error", async () => {
    const client = clientFor(owner);
    expect(await client.send_invoice({ id: invoice })).toMatchObject({
      ok: true,
      value: { id: invoice, status: "Sent" },
    });
    expect(await client.send_invoice({ id: invoice })).toMatchObject({
      ok: false,
      status: 409,
      error: "AlreadySent",
    });
    expect(await client.list_plans()).toEqual({ ok: true, value: [] });
  });

  test("the errors of the runtime", async () => {
    const input = { id: invoice };
    expect(await clientFor(null).send_invoice(input)).toMatchObject({
      status: 401,
      error: "NotAuthenticated",
    });
    const member = clientFor({ ...owner, role: "Member" });
    expect(await member.send_invoice(input)).toMatchObject({ status: 403, error: "Forbidden" });
    expect(await clientFor(owner).send_invoice({ id: "x" })).toMatchObject({
      ok: false,
      status: 422,
      error: "InvalidInput",
      issues: [{ path: "id" }],
    });
  });
});

describe("every kind of input", () => {
  /** The inputs that the handlers get from the calls of `work`. */
  const received = async (
    work: (client: ReturnType<typeof all.createClient>) => Promise<unknown>,
  ) => {
    const inputs: unknown[] = [];
    const overrides: Partial<Handlers> = {};
    for (const name of ["count_orders", "rename_tag", "ping", "list_categories"] as const) {
      overrides[name] = async (input: unknown) => {
        inputs.push(input);
        throw new Error("Only looks at the input");
      };
    }
    const auth = createDevAuth<"Owner" | "Member">({
      secret: "x".repeat(32),
      roles: ["Owner", "Member"],
    });
    const user = {
      tenantId: crypto.randomUUID(),
      userId: crypto.randomUUID(),
      role: "Owner",
    } as const;
    const database = await createTestDatabase(allSchema);
    const options = {
      database,
      auth,
      bus: createEventBus<never>(logger),
      logger,
      ...createTestServices(),
    };
    const app = createAllTypes(options, overrides);
    await work(
      all.createClient({
        baseUrl: `${baseUrl}/`,
        token: () => auth.sign(user),
        fetch: (request) => app.request(request),
      }),
    );
    return inputs;
  };

  test("arrives as it was sent, in a query, a path and a body", async () => {
    const count = {
      at_least: -1,
      weight: "0.50",
      urgent: false,
      after: "2026-01-31T07:00:00.000Z",
      day: "2026-01-31",
      contact: "a+b@example.com",
      total: { minor_units: 5, currency: "EUR" },
      details: { a: [1, null, "ü & ="] },
      state: "Open",
      tags: ["1", "true", "a,b"],
      category: crypto.randomUUID(),
      title: "null",
    } as const;
    const tag = { position: 3, name: "a/b?c#d %20 ü" };
    const inputs = await received(async (client) => {
      await client.count_orders({
        ...count,
        tags: [...count.tags],
        details: { a: [1, null, "ü & ="] },
      });
      await client.rename_tag(tag);
      await client.ping({ text: "x", category: undefined });
      await client.list_categories();
    });
    expect(inputs).toEqual([
      { ...count, approved_by: null },
      tag,
      { text: "x", category: null },
      { code: null },
    ]);
  });

  test("a path value that would change the path is refused before the request", async () => {
    await received(async (client) => {
      for (const name of ["", ".", ".."]) {
        await expect(client.rename_tag({ position: 1, name })).rejects.toThrow("name cannot be");
      }
    });
  });
});

test.each([
  ["a page", new Response("<html>", { status: 502, headers: { "content-type": "text/html" } })],
  ["JSON without an error", Response.json({ message: "Bad gateway" }, { status: 502 })],
])("throws when something else than the API answers with %s", async (_, response) => {
  const client = createClient({ baseUrl, fetch: () => response });
  await expect(client.list_plans()).rejects.toThrow("got status 502");
});
