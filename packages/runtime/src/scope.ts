// Runs one request or listener: one transaction, one tenant, and events that wait for the commit.
import { AnankeError, mapDatabaseError } from "./errors.ts";
import type { Actor, EventBus, EventMap, PendingEvent } from "./events.ts";
import { Err } from "./result.ts";
import { createScopedTables, type Database, type ScopedTables, type Tables } from "./scoped-db.ts";

export type ScopedDb<T extends Tables> = ScopedTables<T> & {
  /**
   * Runs `work` atomically: when it throws or returns `err(...)`, its writes are undone and its
   * events discarded, and the surrounding request can go on. `tx` works like `ctx.db`.
   */
  transaction<R>(work: (tx: ScopedDb<T>) => Promise<R>): Promise<R>;
};

/**
 * Emits the events in `Names`. Those are a parameter of their own, because TypeScript does not accept
 * an emit of all events for an emit of `Pick<Events, ...>`.
 */
export type Emit<Events extends EventMap, Names extends keyof Events = keyof Events> = <
  E extends Names & string,
>(
  event: E,
  payload: Events[E],
) => void;

export type Scope<T extends Tables, Events extends EventMap> = {
  db: ScopedDb<T>;
  emit: Emit<Events>;
};

export type ScopeOptions<T extends Tables, Events extends EventMap> = {
  database: Database;
  /** The entities this request may use. */
  tables: T;
  /** Null for a public endpoint, which can neither use tenant tables nor emit events. */
  actor: Actor | null;
  bus: EventBus<Events>;
};

/** One transaction or savepoint. */
type Level = {
  parent: Level | null;
  open: boolean;
  /** The first failed statement. PostgreSQL refuses to commit a transaction after one. */
  failure: unknown;
  /** Statements that have started but not finished. */
  pending: number;
  events: PendingEvent[];
};

/**
 * Runs `work` in a transaction. When it throws or returns `err(...)`, everything is rolled back.
 * Otherwise the transaction commits, and only then are the events dispatched.
 */
export async function runInScope<T extends Tables, Events extends EventMap, R>(
  { database, tables, actor, bus }: ScopeOptions<T, Events>,
  work: (scope: Scope<T, Events>) => Promise<R>,
): Promise<R> {
  // The innermost open level. Events belong to it, because `emit` is not tied to a transaction.
  let current: Level | null = null;

  const requireOpen = (level: Level | null): Level => {
    for (let l = level; l !== null; l = l.parent) {
      if (!l.open) throw new Error("This transaction has ended. Is an `await` missing?");
    }
    if (level === null) throw new Error("This request has ended. Is an `await` missing?");
    return level;
  };

  const transact = async <S>(
    db: Database,
    parent: Level | null,
    body: (db: ScopedDb<T>) => Promise<S>,
  ): Promise<{ result: S; events: PendingEvent[] }> => {
    if (current !== parent) {
      throw new Error("Another transaction is open. Inside a transaction, start one with `tx`");
    }
    const level: Level = { parent, open: true, failure: undefined, pending: 0, events: [] };
    current = level;
    const returned: { result: S }[] = [];
    try {
      const result = await db.transaction(async (tx) => {
        const value = await body(createDb(tx, level));
        // A statement still running could fail after this point, and nobody would notice.
        if (level.pending > 0 || current !== level) {
          throw new Error("The work ended before its database calls did. Is an `await` missing?");
        }
        if (level.failure !== undefined) throw level.failure;
        if (Err.is(value)) {
          returned.push({ result: value });
          throw new RolledBack();
        }
        // From here on the work is over, so a forgotten query cannot slip in before the commit.
        level.open = false;
        return value;
      });
      return { result, events: level.events };
    } catch (error) {
      const [rolledBack] = returned;
      if (error instanceof RolledBack && rolledBack !== undefined) {
        return { ...rolledBack, events: [] };
      }
      throw mapDatabaseError(error, "transaction");
    } finally {
      level.open = false;
      current = parent;
    }
  };

  const createDb = (db: Database, level: Level): ScopedDb<T> => {
    const scoped = createScopedTables(tables, actor?.tenantId ?? null, async (operation, query) => {
      requireOpen(level);
      // A statement on an outer `db` runs inside the innermost savepoint, so it belongs to that.
      const innermost = current ?? level;
      innermost.pending += 1;
      try {
        return await query(db);
      } catch (error) {
        const mapped = mapDatabaseError(error, operation);
        innermost.failure ??= mapped;
        throw mapped;
      } finally {
        innermost.pending -= 1;
      }
    });
    return {
      ...scoped,
      async transaction(body) {
        requireOpen(level);
        const { result, events } = await transact(db, level, body);
        level.events.push(...events);
        return result;
      },
    };
  };

  const emit: Emit<Events> = (event, payload) => {
    const level = requireOpen(current);
    if (actor === null) {
      throw new AnankeError("Internal", "A public endpoint cannot emit events");
    }
    level.events.push({
      event,
      envelope: {
        id: crypto.randomUUID(),
        tenantId: actor.tenantId,
        actorId: actor.actorId,
        occurredAt: new Date().toISOString(),
        // A copy, so that changing the object later does not change the event.
        payload: structuredClone(payload),
      },
    });
  };

  const { result, events } = await transact(database, null, (db) => work({ db, emit }));
  bus.dispatch(events);
  return result;
}

/** Makes Drizzle roll back when the work returned `err(...)`. Never leaves this file. */
class RolledBack extends Error {}
