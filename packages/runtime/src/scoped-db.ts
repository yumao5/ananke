// The database as handlers see it: one object per entity, already limited to the caller's tenant.
//
// Handlers never get the Drizzle connection or its tables, so there is no query here that could
// leave out the tenant. Everything that could widen a query by accident is an error: an unknown
// field, an `undefined` value, or an update without a condition.
import {
  and,
  asc,
  type Column,
  desc,
  eq,
  getTableColumns,
  getTableName,
  gt,
  gte,
  isNull,
  lt,
  lte,
  type SQL,
  sql,
} from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT, PgTable } from "drizzle-orm/pg-core";
import type { Operation } from "./errors.ts";

/** A Drizzle connection or transaction, whatever the driver. */
export type Database = PgDatabase<PgQueryResultHKT, Record<string, unknown>>;

/** A table that handlers can read but not change, because another module owns it. */
export class ReadOnlyTable<T extends PgTable> {
  readonly table: T;
  constructor(table: T) {
    this.table = table;
  }
}

export function readOnly<T extends PgTable>(table: T): ReadOnlyTable<T> {
  return new ReadOnlyTable(table);
}

/** Generated tables by the name they get on `ctx.db`. */
export type Tables = Record<string, PgTable | ReadOnlyTable<PgTable>>;

type AutomaticField = "id" | "tenant_id" | "created_at" | "updated_at";

export type Row<T extends PgTable> = T["$inferSelect"];
/** Fields for a new row. Ananke fills in the automatic ones. */
export type NewRow<T extends PgTable> = Omit<T["$inferInsert"], AutomaticField>;
export type Changes<T extends PgTable> = Partial<Omit<Row<T>, AutomaticField>>;

/** `Money`, `Json` and `List<T>` fields are stored as JSON and cannot be filtered or sorted by. */
type PlainField<T extends PgTable> = {
  [K in keyof Row<T> &
    keyof T["_"]["columns"]]: T["_"]["columns"][K]["_"]["dataType"] extends "json" ? never : K;
}[keyof Row<T> & keyof T["_"]["columns"]];

/**
 * A value (`null` matches empty fields), a list of which one must match, or comparisons that must
 * all hold. `not` also matches empty fields.
 */
export type Filter<V> =
  | V
  | readonly NonNullable<V>[]
  | {
      not?: V;
      gt?: NonNullable<V>;
      gte?: NonNullable<V>;
      lt?: NonNullable<V>;
      lte?: NonNullable<V>;
    };

/** Conditions that must all hold. */
export type Where<T extends PgTable> = { [K in PlainField<T>]?: Filter<Row<T>[K]> };

export type Query<T extends PgTable> = {
  where?: Where<T>;
  /** Sorts by the first field, then the second and so on. */
  orderBy?: { [K in PlainField<T>]?: "asc" | "desc" };
  limit?: number;
  offset?: number;
};

export type ReadTable<T extends PgTable> = {
  /** The row with this id, or null when the tenant has none. */
  get(id: string): Promise<Row<T> | null>;
  select(query?: Query<T>): Promise<Row<T>[]>;
};

export type WriteTable<T extends PgTable> = ReadTable<T> & {
  insert(values: NewRow<T>): Promise<Row<T>>;
  /**
   * Changes every matching row and returns the new rows. Check and change in one step by putting
   * the old state in the condition: `update({ id, status: "Draft" }, { status: "Sent" })`.
   */
  update(where: Where<T>, changes: Changes<T>): Promise<Row<T>[]>;
  /** Deletes every matching row and returns the deleted rows. */
  delete(where: Where<T>): Promise<Row<T>[]>;
};

/** `Tenant` itself is read-only: tenants are created outside the application's handlers. */
export type ScopedTables<T extends Tables> = {
  readonly [K in keyof T]: T[K] extends ReadOnlyTable<infer Table>
    ? ReadTable<Table>
    : T[K] extends PgTable
      ? T[K]["_"]["name"] extends "tenants"
        ? ReadTable<T[K]>
        : WriteTable<T[K]>
      : never;
};

type UntypedRow = Record<string, unknown>;
type Run = <T>(operation: Operation, query: (db: Database) => PromiseLike<T>) => Promise<T>;

/** `run` executes every query, which is where the scope hooks in. */
export function createScopedTables<T extends Tables>(
  tables: T,
  tenantId: string | null,
  run: Run,
): ScopedTables<T> {
  const scoped = Object.fromEntries(
    Object.entries(tables).map(([name, entry]) => [
      name,
      entry instanceof ReadOnlyTable
        ? createTable(entry.table, tenantId, run, true)
        : createTable(entry, tenantId, run, false),
    ]),
  );
  // Object.fromEntries loses which key belongs to which table. Keys and values both come from
  // `tables`, and createTable returns the methods that ScopedTables lists.
  return scoped as ScopedTables<T>;
}

function createTable(table: PgTable, tenantId: string | null, run: Run, isReadOnly: boolean) {
  const name = getTableName(table);
  const columns = getTableColumns(table);
  const isTenantTable = name === "tenants";
  const { id, tenant_id } = columns;
  const tenantColumn = isTenantTable ? id : tenant_id;
  if (tenantColumn !== undefined && tenantId === null) {
    throw new Error(`The table ${name} holds tenant data, but this request has no tenant`);
  }

  const column = (field: string): Column => {
    const found = Object.hasOwn(columns, field) ? columns[field] : undefined;
    if (found === undefined) throw new TypeError(`${name} has no field "${field}"`);
    return found;
  };

  const plainColumn = (field: string): Column => {
    const found = column(field);
    if (found.dataType === "json") {
      throw new TypeError(`Cannot filter or sort ${name} by "${field}", which is stored as JSON`);
    }
    return found;
  };

  /** The caller's conditions, always together with the tenant. */
  const condition = (where: UntypedRow): SQL | undefined =>
    and(
      tenantColumn === undefined ? undefined : eq(tenantColumn, tenantId),
      ...Object.entries(where).map(([field, filter]) => filterSql(plainColumn(field), filter)),
    );

  const requireCondition = (where: UntypedRow, operation: string): SQL | undefined => {
    if (Object.keys(where).length === 0) {
      throw new TypeError(`${operation} on ${name} needs a condition`);
    }
    return condition(where);
  };

  const checkValues = (values: UntypedRow): void => {
    for (const field of Object.keys(values)) {
      column(field);
      if (["id", "tenant_id", "created_at", "updated_at"].includes(field)) {
        throw new TypeError(`Ananke sets the field "${field}" of ${name} itself`);
      }
    }
  };

  const select = async (query: Query<PgTable> = {}): Promise<UntypedRow[]> => {
    const { where = {}, orderBy = {}, limit, offset } = query;
    const filter = condition(where);
    const order = Object.entries(orderBy).map(([field, direction]) => {
      if (direction !== "asc" && direction !== "desc") {
        throw new TypeError(`The order of "${field}" must be "asc" or "desc"`);
      }
      return (direction === "asc" ? asc : desc)(plainColumn(field));
    });
    return run("select", (db) => {
      let statement = db
        .select()
        .from(table)
        .where(filter)
        .orderBy(...order)
        .$dynamic();
      if (limit !== undefined) statement = statement.limit(limit);
      if (offset !== undefined) statement = statement.offset(offset);
      return statement;
    });
  };

  const read = {
    select,
    async get(id: string): Promise<UntypedRow | null> {
      const [row] = await select({ where: { id }, limit: 1 });
      return row ?? null;
    },
  };
  if (isTenantTable || isReadOnly) return read;

  return {
    ...read,
    async insert(values: UntypedRow): Promise<UntypedRow> {
      checkValues(values);
      const row = tenantColumn === undefined ? values : { ...values, tenant_id: tenantId };
      const [inserted] = await run("insert", (db) => db.insert(table).values(row).returning());
      if (inserted === undefined) throw new Error(`Insert into ${name} returned no row`);
      return inserted;
    },
    async update(where: UntypedRow, changes: UntypedRow): Promise<UntypedRow[]> {
      const filter = requireCondition(where, "update");
      checkValues(changes);
      return run("update", (db) => db.update(table).set(changes).where(filter).returning());
    },
    async delete(where: UntypedRow): Promise<UntypedRow[]> {
      const filter = requireCondition(where, "delete");
      return run("delete", (db) => db.delete(table).where(filter).returning());
    },
  };
}

const COMPARISONS: ReadonlyMap<string, (column: Column, value: unknown) => SQL> = new Map([
  ["gt", gt],
  ["gte", gte],
  ["lt", lt],
  ["lte", lte],
  // Unlike `<>`, this treats an empty field as different from every value.
  [
    "not",
    (column: Column, value: unknown) =>
      sql`${column} is distinct from ${value === null ? sql`null` : sql.param(value, column)}`,
  ],
]);

/**
 * The whole list is one parameter. `in` has one for each value, and PostgreSQL refuses a statement
 * with more than 65,535.
 */
function listSql(column: Column, values: readonly unknown[]): SQL {
  const encoded = values.map((value) => column.mapToDriverValue(value));
  return sql`${column} = any(${sql.param(encoded)})`;
}

function filterSql(column: Column, filter: unknown): SQL | undefined {
  // Dropping the condition instead would return rows the caller did not ask for.
  if (filter === undefined) throw new TypeError(`The condition on "${column.name}" is undefined`);
  if (filter === null) return isNull(column);
  if (Array.isArray(filter)) return listSql(column, filter);
  if (typeof filter !== "object") return eq(column, filter);
  const comparisons = Object.entries(filter);
  if (comparisons.length === 0) throw new TypeError(`The condition on "${column.name}" is empty`);
  return and(
    ...comparisons.map(([operator, value]) => {
      const compare = COMPARISONS.get(operator);
      if (compare === undefined) throw new TypeError(`Unknown comparison "${operator}"`);
      if (value === undefined || (value === null && operator !== "not")) {
        throw new TypeError(`The comparison "${operator}" on "${column.name}" has no value`);
      }
      return compare(column, value);
    }),
  );
}
