import { beforeAll, describe, expect, expectTypeOf, test } from "vitest";
import * as all from "../../compiler/test/apps/all-types/generated/schema.ts";
import { AnankeError, err, ok, type ScopedDb, type WriteTable } from "../src/index.ts";
import { createEventBus, readOnly, runInScope } from "../src/server.ts";
import { createTestDatabase } from "../src/testing.ts";
import {
  amount,
  createTestApp,
  customers,
  invoices,
  plans,
  type TestScope,
  tables,
} from "./setup.ts";

let app: Awaited<ReturnType<typeof createTestApp>>;
let a: Awaited<ReturnType<typeof app.createTenant>>;
let b: Awaited<ReturnType<typeof app.createTenant>>;

beforeAll(async () => {
  app = await createTestApp();
  a = await app.createTenant();
  b = await app.createTenant();
});

type Db = TestScope["db"];

// Every test below runs on ctx.db, in a transaction, and in a transaction inside a transaction.
const PLACES: [string, <R>(db: Db, work: (db: Db) => Promise<R>) => Promise<R>][] = [
  ["ctx.db", (db, work) => work(db)],
  ["a transaction", (db, work) => db.transaction(work)],
  ["a nested transaction", (db, work) => db.transaction((tx) => tx.transaction(work))],
];

describe.each(PLACES)("tenant A cannot reach tenant B through %s:", (_, inPlace) => {
  const asA = <R>(work: (db: Db) => Promise<R>) => app.run(a.actor, ({ db }) => inPlace(db, work));

  /** Runs an attack as tenant A and checks that it changed nothing of tenant B. */
  const attack = async <R>(work: (db: Db) => Promise<R>): Promise<R | unknown> => {
    const before = await app.snapshot(b.tenantId);
    const result = await asA(work).catch((error: unknown) => error);
    expect(await app.snapshot(b.tenantId)).toEqual(before);
    return result;
  };

  test("get", async () => {
    expect(await asA((db) => db.invoices.get(b.invoice.id))).toBeNull();
    expect(await asA((db) => db.customers.get(b.customer.id))).toBeNull();
    expect(await asA((db) => db.users.get(b.userId))).toBeNull();
    expect(await asA((db) => db.tenants.get(b.tenantId))).toBeNull();
    expect((await asA((db) => db.invoices.get(a.invoice.id)))?.id).toBe(a.invoice.id);
  });

  test("select", async () => {
    const tenantsOf = (rows: { tenant_id: string }[]) => new Set(rows.map((row) => row.tenant_id));
    expect(tenantsOf(await asA((db) => db.customers.select()))).toEqual(new Set([a.tenantId]));
    expect(tenantsOf(await asA((db) => db.users.select()))).toEqual(new Set([a.tenantId]));
    expect((await asA((db) => db.tenants.select())).map(({ id }) => id)).toEqual([a.tenantId]);
    const where = { id: [a.invoice.id, b.invoice.id] };
    const found = await asA((db) => db.invoices.select({ where }));
    expect(found.map(({ id }) => id)).toEqual([a.invoice.id]);
    expect(await asA((db) => db.invoices.select({ where: { tenant_id: b.tenantId } }))).toEqual([]);
    const others = { where: { tenant_id: { not: a.tenantId } } };
    expect(await asA((db) => db.invoices.select(others))).toEqual([]);
  });

  test("update", async () => {
    const update = (where: Parameters<Db["invoices"]["update"]>[0]) =>
      attack((db) => db.invoices.update(where, { note: "hacked" }));
    expect(await update({ id: b.invoice.id })).toEqual([]);
    expect(await update({ tenant_id: b.tenantId })).toEqual([]);
    expect(await update({ customer: b.customer.id })).toEqual([]);
    // Matches rows of both tenants, but only changes A's.
    await update({ status: "Draft" });
  });

  test("delete", async () => {
    expect(await attack((db) => db.invoices.delete({ id: b.invoice.id }))).toEqual([]);
    expect(
      await attack((db) =>
        db.invoices.delete({ created_at: { gt: "2000-01-01T00:00:00Z" }, tenant_id: b.tenantId }),
      ),
    ).toEqual([]);
  });

  test("insert and update with a reference to B", async () => {
    const notFound = { code: "NotFound", message: "A referenced row does not exist" };
    const customer = b.customer.id;
    expect(await attack((db) => db.invoices.insert({ customer, amount }))).toMatchObject(notFound);
    expect(
      await attack((db) => db.invoices.update({ id: a.invoice.id }, { customer })),
    ).toMatchObject(notFound);
    // The same answer as for a row that does not exist at all.
    const missing = crypto.randomUUID();
    expect(await attack((db) => db.invoices.insert({ customer: missing, amount }))).toMatchObject(
      notFound,
    );
  });

  test("smuggling in tenant_id or id past the types", async () => {
    const smuggled = { name: "x", email: "x@example.com", tenant_id: b.tenantId };
    expect(await attack((db) => db.customers.insert(smuggled))).toBeInstanceOf(TypeError);
    const changes = { tenant_id: b.tenantId };
    const move = (db: Db) =>
      // @ts-expect-error tenant_id cannot be changed
      db.customers.update({ id: a.customer.id }, changes);
    expect(await attack(move)).toBeInstanceOf(TypeError);
    const withId = { name: "x", email: "x@example.com", id: b.customer.id };
    expect(await attack((db) => db.customers.insert(withId))).toBeInstanceOf(TypeError);
  });
});

describe("queries", () => {
  const inA = <R>(work: (db: Db) => Promise<R>) => app.run(a.actor, ({ db }) => work(db));

  test("insert fills in the automatic fields and the defaults", async () => {
    const invoice = await inA((db) => db.invoices.insert({ customer: a.customer.id, amount }));
    expect(invoice).toMatchObject({ tenant_id: a.tenantId, amount, status: "Draft", note: null });
    expect(invoice.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  test("filters, sorting and paging", async () => {
    const tenant = await app.createTenant();
    const codes = (query: Parameters<Db["customers"]["select"]>[0]) =>
      app.run(tenant.actor, async ({ db }) =>
        (await db.customers.select(query)).map(({ name }) => name),
      );
    await app.run(tenant.actor, async ({ db }) => {
      for (const name of ["Bob", "Cid", "Dan"]) {
        await db.customers.insert({ name, email: `${name}@example.com` });
      }
    });
    const orderBy = { name: "asc" } as const;
    expect(await codes({ orderBy: { name: "desc" } })).toEqual(["Dan", "Cid", "Bob", "Ann"]);
    expect(await codes({ orderBy, limit: 2, offset: 1 })).toEqual(["Bob", "Cid"]);
    expect(await codes({ orderBy, limit: 0 })).toEqual([]);
    expect(await codes({ orderBy, where: { name: ["Ann", "Dan", "Eve"] } })).toEqual([
      "Ann",
      "Dan",
    ]);
    expect(await codes({ where: { name: [] } })).toEqual([]);
    expect(await codes({ orderBy, where: { name: { gt: "Ann", lte: "Cid" } } })).toEqual([
      "Bob",
      "Cid",
    ]);
    expect(await codes({ orderBy, where: { name: { not: "Bob" } } })).toEqual([
      "Ann",
      "Cid",
      "Dan",
    ]);
    expect(await codes({ where: { name: "Bob", email: "ann@example.com" } })).toEqual([]);
    expect(await codes({ where: { created_at: { lt: "2000-01-01T00:00:00Z" } } })).toEqual([]);
  });

  test("null matches empty fields, and `not` a value includes them", async () => {
    const tenant = await app.createTenant();
    const count = (where: Parameters<Db["invoices"]["update"]>[0]) =>
      app.run(tenant.actor, async ({ db }) => (await db.invoices.select({ where })).length);
    expect([await count({ note: null }), await count({ note: { not: null } })]).toEqual([1, 0]);
    expect([await count({ note: "x" }), await count({ note: { not: "x" } })]).toEqual([0, 1]);
  });

  test("a list of values matches whatever the type of the field", async () => {
    const database = await createTestDatabase(all);
    const [tenant] = await database.insert(all.tenants).values({}).returning();
    const actor = { tenantId: tenant?.id ?? "", actorId: tenant?.id ?? "" };
    const { orders, categories } = all;
    const options = { database, tables: { orders, categories }, actor, bus: createEventBus() };
    await runInScope(options, async ({ db }) => {
      const { id: category } = await db.categories.insert({ code: "A" });
      const common = { category, contact: "a@example.com", total: amount, details: {}, tags: [] };
      const order = await db.orders.insert({
        ...common,
        title: `"quoted", {a} \\ 'NULL'`,
        body: "",
        quantity: 7,
        weight: "12.50",
        urgent: true,
        due_at: "2026-02-03T04:05:06.789Z",
        day: "2026-02-03",
        previous_state: "Closed",
      });
      await db.orders.insert({ ...common, title: "NULL", body: "other", quantity: 1 });
      const other = crypto.randomUUID();
      const { id, title, quantity, weight, urgent, due_at, day, previous_state } = order;
      for (const where of [
        { id: [id, other] },
        { title: [title, "b,c"] },
        { body: ["", "null"] },
        { quantity: [quantity, 8] },
        { weight: [weight, "99.9"] },
        { urgent: [urgent] },
        { due_at: [due_at, "2000-01-01T00:00:00+02:00"] },
        { day: [day, "2000-01-01"] },
        { previous_state: [previous_state ?? "Open", "Open" as const] },
      ]) {
        const found = await db.orders.select({ where });
        expect([where, found.map((row) => row.id)]).toEqual([where, [id]]);
      }
      expect(await db.orders.select({ where: { category: [category] } })).toHaveLength(2);
    });
  });

  test("a list can have more values than a statement can have parameters", async () => {
    const { tenantId, actor, invoice } = await app.createTenant();
    const before = await app.snapshot(b.tenantId);
    const id: string[] = Array.from({ length: 70_000 }, () => crypto.randomUUID());
    id.push(invoice.id, b.invoice.id);
    const found = await app.run(actor, ({ db }) => db.invoices.select({ where: { id } }));
    expect(found).toMatchObject([{ id: invoice.id, tenant_id: tenantId }]);
    const changed = await app.run(actor, ({ db }) => db.invoices.update({ id }, { note: "x" }));
    expect(changed).toHaveLength(1);
    expect(await app.run(actor, ({ db }) => db.invoices.delete({ id }))).toHaveLength(1);
    expect(await app.snapshot(b.tenantId)).toEqual(before);
  });

  test("update can check and change in one step", async () => {
    const tenant = await app.createTenant();
    const send = () =>
      app.run(tenant.actor, ({ db }) =>
        db.invoices.update({ id: tenant.invoice.id, status: "Draft" }, { status: "Sent" }),
      );
    expect(await send()).toMatchObject([{ id: tenant.invoice.id, status: "Sent" }]);
    expect(await send()).toEqual([]);
  });

  test("delete returns what it deleted", async () => {
    const tenant = await app.createTenant();
    const rows = await app.run(tenant.actor, ({ db }) => db.invoices.delete({ status: "Draft" }));
    expect(rows.map(({ id }) => id)).toEqual([tenant.invoice.id]);
  });

  // Each of these would otherwise affect or return more rows than was meant.
  test.each<[string, (db: Db) => Promise<unknown>]>([
    ["update without a condition", (db) => db.invoices.update({}, { note: "x" })],
    ["delete without a condition", (db) => db.invoices.delete({})],
    // @ts-expect-error undefined is not a condition
    ["undefined condition", (db) => db.invoices.delete({ id: undefined })],
    // @ts-expect-error undefined is not a comparison value
    ["undefined comparison", (db) => db.invoices.select({ where: { note: { not: undefined } } })],
    ["empty comparison", (db) => db.invoices.select({ where: { note: {} } })],
    // @ts-expect-error no such field
    ["unknown field", (db) => db.invoices.select({ where: { stauts: "Draft" } })],
    // @ts-expect-error no such comparison
    ["unknown comparison", (db) => db.invoices.select({ where: { note: { like: "%" } } })],
    // @ts-expect-error Money is stored as JSON
    ["filter by a JSON field", (db) => db.invoices.select({ where: { amount } })],
    // @ts-expect-error Money is stored as JSON
    ["sort by a JSON field", (db) => db.invoices.select({ orderBy: { amount: "asc" } })],
    // @ts-expect-error no such field
    ["unknown field in an update", (db) => db.invoices.update({ id: "x" }, { nope: 1 })],
  ])("%s is a TypeError", async (_, work) => {
    await expect(inA(work)).rejects.toBeInstanceOf(TypeError);
  });
});

describe("database errors", () => {
  const failure = async (work: (db: Db) => Promise<unknown>) => {
    const error = await app.run(a.actor, ({ db }) => work(db)).catch((e: unknown) => e);
    if (!(error instanceof AnankeError))
      throw new Error("expected an AnankeError", { cause: error });
    return error;
  };

  test("become errors with a status, without details of the database", async () => {
    const duplicate = await failure((db) =>
      db.customers.insert({ name: "x", email: "ann@example.com" }),
    );
    expect([duplicate.code, duplicate.status]).toEqual(["Conflict", 409]);
    const referenced = await failure((db) => db.customers.delete({ id: a.customer.id }));
    expect([referenced.code, referenced.status]).toEqual(["Conflict", 409]);
    const broken = await failure((db) => db.customers.get("not a uuid"));
    expect([broken.code, broken.status]).toEqual(["Internal", 500]);
    for (const { message } of [duplicate, referenced, broken]) {
      expect(message).not.toMatch(/customers|invoices|ann@|uuid|select|insert/i);
    }
    expect(duplicate.cause).toBeDefined();
  });

  test("cannot be swallowed: the request fails instead of reporting success", async () => {
    const error = await failure(async (db) => {
      await db.customers.insert({ name: "Lost", email: "lost@example.com" });
      await db.customers.insert({ name: "x", email: "ann@example.com" }).catch(() => undefined);
      return ok("saved");
    });
    expect(error.code).toBe("Conflict");
  });

  test("can be handled in a transaction, and the request goes on", async () => {
    const result = await app.run(a.actor, async ({ db }) => {
      const taken = await db
        .transaction((tx) => tx.customers.insert({ name: "x", email: "ann@example.com" }))
        .then(
          () => false,
          (error: unknown) => error instanceof AnankeError && error.code === "Conflict",
        );
      const customer = await db.customers.insert({ name: "Kept", email: "kept@example.com" });
      return { taken, customer };
    });
    expect(result.taken).toBe(true);
    const kept = await app.run(a.actor, ({ db }) => db.customers.get(result.customer.id));
    expect(kept?.name).toBe("Kept");
  });
});

describe("public endpoints", () => {
  const bus = createEventBus();

  test("can use global entities", async () => {
    const options = { database: app.database, tables: { plans }, actor: null, bus };
    const plan = await runInScope(options, ({ db }) =>
      db.plans.insert({ code: "free", monthly_price: amount }),
    );
    expect((await runInScope(options, ({ db }) => db.plans.select())).map(({ id }) => id)).toEqual([
      plan.id,
    ]);
  });

  test.each(["customers", "invoices", "users", "tenants"] as const)(
    "cannot use %s",
    async (name) => {
      const options = {
        database: app.database,
        tables: { [name]: tables[name] },
        actor: null,
        bus,
      };
      await expect(runInScope(options, async () => ok(1))).rejects.toThrow("has no tenant");
    },
  );

  test("cannot emit events", async () => {
    const options = { database: app.database, tables: {}, actor: null, bus };
    await expect(runInScope(options, async ({ emit }) => emit("X", {}))).rejects.toThrow(
      "cannot emit",
    );
  });
});

describe("types", () => {
  test("rows are typed, and tenants are read-only", () => {
    expectTypeOf<Db["invoices"]>().toEqualTypeOf<WriteTable<typeof invoices>>();
    expectTypeOf<Awaited<ReturnType<Db["invoices"]["insert"]>>["status"]>().toEqualTypeOf<
      "Draft" | "Sent" | "Paid"
    >();
    expectTypeOf<keyof Db["tenants"]>().toEqualTypeOf<"get" | "select">();
    expectTypeOf(err("Gone").error).toEqualTypeOf<"Gone">();
  });
});

describe("a table of another module", () => {
  const scopedTables = { customers: readOnly(customers), invoices, plans: readOnly(plans) };
  const run = <R>(work: (db: ScopedDb<typeof scopedTables>) => Promise<R>) =>
    runInScope(
      { database: app.database, tables: scopedTables, actor: a.actor, bus: app.bus },
      ({ db }) => work(db),
    );

  test("can be read, only for the own tenant", async () => {
    expect(await run((db) => db.customers.get(a.customer.id))).toMatchObject({ name: "Ann" });
    expect(await run((db) => db.customers.get(b.customer.id))).toBeNull();
    const rows = await run((db) => db.transaction((tx) => tx.customers.select()));
    expect(new Set(rows.map(({ tenant_id }) => tenant_id))).toEqual(new Set([a.tenantId]));
  });

  test("has no write methods, in the types and when it runs", async () => {
    type Db = ScopedDb<typeof scopedTables>;
    expectTypeOf<keyof Db["customers"]>().toEqualTypeOf<"get" | "select">();
    expectTypeOf<Db["invoices"]>().toEqualTypeOf<WriteTable<typeof invoices>>();
    const methods = await run(async (db) => [
      ...[db.customers, db.plans].map((table) => Object.keys(table).sort()),
      ...(await db.transaction(async (tx) => [Object.keys(tx.customers).sort()])),
    ]);
    expect(methods).toEqual([
      ["get", "select"],
      ["get", "select"],
      ["get", "select"],
    ]);
  });
});
