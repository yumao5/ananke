import { afterEach, beforeAll, describe, expect, test } from "vitest";
import { type EventEnvelope, err, ok, type Result } from "../src/index.ts";
import { runInScope } from "../src/server.ts";
import { amount, createTestApp, tables } from "./setup.ts";

let app: Awaited<ReturnType<typeof createTestApp>>;
let tenant: Awaited<ReturnType<typeof app.createTenant>>;
const pings: EventEnvelope<{ n: number }>[] = [];

beforeAll(async () => {
  app = await createTestApp();
  tenant = await app.createTenant();
  app.bus.on("Ping", "record", async (envelope) => {
    pings.push(envelope);
  });
});
afterEach(async () => {
  await app.bus.idle();
  pings.length = 0;
});

const delivered = async () => {
  await app.bus.idle();
  return pings.map(({ payload }) => payload.n);
};
const customer = (name: string) => ({ name, email: `${name}@example.com` });
const names = () =>
  app.run(tenant.actor, async ({ db }) =>
    (await db.customers.select({ orderBy: { name: "asc" } })).map(({ name }) => name),
  );

describe("commit and rollback", () => {
  test("a successful request saves its writes and then dispatches its events, in order", async () => {
    await app.run(tenant.actor, async ({ db, emit }) => {
      emit("Ping", { n: 1 });
      await db.customers.insert(customer("Saved"));
      emit("Ping", { n: 2 });
      await app.bus.idle();
      expect(pings).toEqual([]);
    });
    expect(await delivered()).toEqual([1, 2]);
    expect(await names()).toContain("Saved");
  });

  test("a listener sees the committed data", async () => {
    const seen: (string | undefined)[] = [];
    app.bus.on("InvoicePaid", "read", (envelope) =>
      app.run(envelope, async ({ db }) => {
        seen.push((await db.invoices.get(envelope.payload.invoice))?.status);
      }),
    );
    await app.run(tenant.actor, async ({ db, emit }) => {
      const { id } = tenant.invoice;
      await db.invoices.update({ id }, { status: "Paid" });
      emit("InvoicePaid", { invoice: id, amount });
    });
    await app.bus.idle();
    expect(seen).toEqual(["Paid"]);
  });

  test("returning err rolls back, discards the events and returns the error", async () => {
    const result = await app.run(
      tenant.actor,
      async ({ db, emit }): Promise<Result<string, "AlreadySent">> => {
        await db.customers.insert(customer("ReturnedErr"));
        emit("Ping", { n: 1 });
        return err("AlreadySent");
      },
    );
    expect(result).toEqual(err("AlreadySent"));
    expect(await delivered()).toEqual([]);
    expect(await names()).not.toContain("ReturnedErr");
  });

  test("throwing rolls back, discards the events and throws the same error", async () => {
    const error = new Error("boom");
    const request = app.run(tenant.actor, async ({ db, emit }) => {
      await db.customers.insert(customer("Thrown"));
      emit("Ping", { n: 1 });
      throw error;
    });
    await expect(request).rejects.toBe(error);
    expect(await delivered()).toEqual([]);
    expect(await names()).not.toContain("Thrown");
  });

  test("a rolled back transaction only loses its own writes and events", async () => {
    await app.run(tenant.actor, async ({ db, emit }) => {
      emit("Ping", { n: 1 });
      const failed = await db.transaction(async (tx) => {
        await tx.customers.insert(customer("Inner"));
        emit("Ping", { n: 2 });
        await tx.transaction(async () => emit("Ping", { n: 3 }));
        return err("No");
      });
      expect(failed).toEqual(err("No"));
      await expect(
        db.transaction(async () => {
          emit("Ping", { n: 4 });
          throw new Error("boom");
        }),
      ).rejects.toThrow("boom");
      await db.transaction(async (tx) => {
        await tx.customers.insert(customer("Outer"));
        emit("Ping", { n: 5 });
      });
      emit("Ping", { n: 6 });
    });
    expect(await delivered()).toEqual([1, 5, 6]);
    const saved = await names();
    expect(saved).toContain("Outer");
    expect(saved).not.toContain("Inner");
  });

  test("events of a committed transaction are lost when the request fails later", async () => {
    await app.run(tenant.actor, async ({ db, emit }) => {
      await db.transaction(async () => emit("Ping", { n: 1 }));
      return err("No");
    });
    expect(await delivered()).toEqual([]);
  });

  test("a row with a field named ok is not mistaken for an error", async () => {
    const row = { ok: false, error: "just data" };
    await app.run(tenant.actor, async ({ emit }) => {
      emit("Ping", { n: 1 });
      return row;
    });
    expect(await delivered()).toEqual([1]);
  });
});

describe("misuse", () => {
  test("using db, tx or emit after the end is an error", async () => {
    const late = await app.run(tenant.actor, async ({ db, emit }) => {
      const tx = await db.transaction(async (inner) => ({ inner }));
      await expect(tx.inner.customers.select()).rejects.toThrow("has ended");
      return { db, emit };
    });
    await expect(late.db.customers.insert(customer("Late"))).rejects.toThrow("has ended");
    await expect(late.db.transaction(async () => 1)).rejects.toThrow("has ended");
    expect(() => late.emit("Ping", { n: 1 })).toThrow("has ended");
    expect(await names()).not.toContain("Late");
  });

  test("a forgotten await fails the request instead of losing the write", async () => {
    const request = app.run(tenant.actor, async ({ db }) => {
      void db.customers.insert(customer("Forgotten")).catch(() => undefined);
      return ok("done");
    });
    await expect(request).rejects.toThrow("Is an `await` missing?");
    expect(await names()).not.toContain("Forgotten");
  });

  test("two transactions at the same time are an error", async () => {
    const request = app.run(tenant.actor, ({ db }) =>
      Promise.all([
        db.transaction(async (tx) => tx.customers.select()),
        db.transaction(async () => 1),
      ]),
    );
    await expect(request).rejects.toThrow("Another transaction is open");
  });
});

describe("events", () => {
  test("the envelope has the tenant and actor of the request", async () => {
    await app.run(tenant.actor, async ({ emit }) => emit("Ping", { n: 1 }));
    await app.bus.idle();
    expect(pings).toEqual([
      {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        ...tenant.actor,
        occurredAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
        payload: { n: 1 },
      },
    ]);
  });

  test("a listener works in the tenant that emitted the event, whatever the payload says", async () => {
    const [one, two] = [await app.createTenant(), await app.createTenant()];
    const seen: Record<string, unknown>[] = [];
    app.bus.on("InvoicePaid", "tenant", (envelope) =>
      app.run(envelope, async ({ db }) => {
        const rows = await db.invoices.select();
        seen.push({
          tenants: [...new Set(rows.map(({ tenant_id }) => tenant_id))],
          found: (await db.invoices.get(envelope.payload.invoice))?.id ?? null,
        });
      }),
    );
    const pay = (from: typeof one, invoice: string) =>
      app.run(from.actor, async ({ emit }) => emit("InvoicePaid", { invoice, amount }));
    await pay(one, one.invoice.id);
    await app.bus.idle();
    await pay(one, two.invoice.id);
    await app.bus.idle();
    await pay(two, two.invoice.id);
    await app.bus.idle();
    expect(seen).toEqual([
      { tenants: [one.tenantId], found: one.invoice.id },
      { tenants: [one.tenantId], found: null },
      { tenants: [two.tenantId], found: two.invoice.id },
    ]);
  });

  test("requests of different tenants at the same time stay apart", async () => {
    const all = await Promise.all(Array.from({ length: 5 }, () => app.createTenant()));
    const results = await Promise.all(
      all.map(({ actor }) =>
        app.run(actor, async ({ db, emit }) => {
          emit("Ping", { n: 0 });
          await db.customers.insert(customer("Same"));
          return (await db.customers.select()).map(({ tenant_id }) => tenant_id);
        }),
      ),
    );
    expect(results).toEqual(all.map(({ tenantId }) => [tenantId, tenantId]));
    await app.bus.idle();
    expect(new Set(pings.map(({ tenantId }) => tenantId))).toEqual(
      new Set(all.map(({ tenantId }) => tenantId)),
    );
  });

  test("a failing listener is logged and affects neither the request nor other listeners", async () => {
    const { tenantId } = tenant;
    app.bus.on("Ping", "broken", async ({ payload }) => {
      payload.n = 99;
      throw new Error("listener failed");
    });
    const result = await app.run(tenant.actor, async ({ emit }) => {
      emit("Ping", { n: 7 });
      return ok("fine");
    });
    expect(result).toEqual(ok("fine"));
    expect(await delivered()).toEqual([7]);
    expect(app.logged).toMatchObject([
      {
        message: "Event listener failed",
        details: { listener: "broken", event: "Ping", tenantId },
      },
    ]);
  });

  test("the payload is copied when the event is emitted", async () => {
    await app.run(tenant.actor, async ({ emit }) => {
      const payload = { n: 1 };
      emit("Ping", payload);
      payload.n = 2;
    });
    expect(await delivered()).toEqual([1]);
  });

  test("emit only takes declared events with their payload", async () => {
    const { database, bus } = app;
    await runInScope({ database, tables, actor: tenant.actor, bus }, async ({ emit }) => {
      const misuse = () => {
        // @ts-expect-error no such event
        emit("Pong", { n: 1 });
        // @ts-expect-error wrong payload
        emit("Ping", { n: "1" });
      };
      expect(misuse).toBeTypeOf("function");
    });
  });
});
