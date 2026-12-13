import { describe, expect, expectTypeOf, test } from "vitest";
import { columnName, sqlName, tableConst, tableName, typeName } from "../src/codegen/naming.ts";
import { parse } from "../src/parser.ts";
// Written by snapshots.test.ts. These are real modules, so `tsc -b` checks them in strict mode.
import type {
  AddCategoryContext,
  GetOrderContext,
  ListCategoriesContext,
} from "./apps/all-types/generated/context.ts";
import type * as schema from "./apps/all-types/generated/schema.ts";
import * as types from "./apps/all-types/generated/types.ts";
import type {
  ListPlansContext,
  NotifyOnPaidContext,
  SendInvoiceContext,
} from "./apps/invoicing/generated/context.ts";

describe("generated types", () => {
  test("database rows have the same type as the zod schemas", () => {
    expectTypeOf<typeof schema.orders.$inferSelect>().toEqualTypeOf<types.Order>();
    expectTypeOf<typeof schema.shipments.$inferSelect>().toEqualTypeOf<types.Shipment>();
    expectTypeOf<typeof schema.categories.$inferSelect>().toEqualTypeOf<types.Category>();
    expectTypeOf<typeof schema.users.$inferSelect>().toEqualTypeOf<types.User>();
    expectTypeOf<typeof schema.tenants.$inferSelect>().toEqualTypeOf<types.Tenant>();
  });

  test("a union is a union of string literals", () => {
    expectTypeOf<types.Order["state"]>().toEqualTypeOf<"Open" | "Closed">();
    expectTypeOf<types.Order["previous_state"]>().toEqualTypeOf<"Open" | "Closed" | null>();
  });

  test("leaving out an Option field of an input means null", () => {
    const input = { states: ["Open"], ids: [] };
    expect(types.SearchOrdersInput.parse(input)).toEqual({ ...input, text: null });
    // In an event or an entity it must be there.
    const event = { order: crypto.randomUUID(), by: crypto.randomUUID() };
    expect(types.OrderClosed.safeParse(event).success).toBe(false);
    expect(types.OrderClosed.safeParse({ ...event, at: null }).success).toBe(true);
  });

  test.each([
    [types.Money, { minor_units: 1250, currency: "EUR" }, true],
    [types.Money, { minor_units: 12.5, currency: "EUR" }, false],
    [types.Money, { minor_units: 1250, currency: "euro" }, false],
    [types.Json, { a: [1, null, "x"] }, true],
    [types.Json, [], true],
    [types.Json, null, false],
    [types.Json, "text", false],
    [types.Order.shape.weight, "-12.50", true],
    [types.Order.shape.weight, "1e5", false],
    [types.Order.shape.quantity, 2147483648, false],
    [types.Order.shape.due_at, "2026-01-31T09:00:00+02:00", true],
    [types.Order.shape.due_at, "2026-01-31", false],
    [types.Order.shape.day, "2026-02-30", false],
    [types.Order.shape.contact, "nobody", false],
    [types.Order.shape.state, "open", false],
  ])("case %#: %j", (schemaOfType, value, valid) => {
    expect(schemaOfType.safeParse(value).success).toBe(valid);
  });
});

describe("names", () => {
  test.each([
    ["Invoice", "invoices", "invoices"],
    ["InvoiceItem", "invoice_items", "invoiceItems"],
    ["HTTPServer", "http_servers", "httpServers"],
    ["Category", "categories", "categories"],
    ["Day", "days", "days"],
    ["Box", "boxes", "boxes"],
    ["Address2", "address2s", "address2s"],
  ])("%s", (entity, table, constant) => {
    expect([tableName(entity), tableConst(entity)]).toEqual([table, constant]);
  });

  test("type names are PascalCase", () => {
    expect(["send_invoice", "Invoice", "class"].map(typeName)).toEqual([
      "SendInvoice",
      "Invoice",
      "Class",
    ]);
  });

  test("long SQL names are cut to 63 characters but stay different", () => {
    const [a, b] = [sqlName("x".repeat(70), "a"), sqlName("x".repeat(70), "b")];
    expect([a.length, b.length]).toEqual([63, 63]);
    expect(a).not.toBe(b);
  });

  test("reference columns end in _id exactly once", () => {
    const { ast } = parse("event E { a: Id<X>, b_id: Option<Id<X>>, c: Int, d: List<Id<X>> }", "");
    const [event] = ast.declarations;
    if (event?.kind !== "event") throw new Error("expected an event");
    expect(event.fields.map(columnName)).toEqual(["a_id", "b_id", "c", "d"]);
  });
});

// Written by hand, because the generated type tests come from the same code as the types.
describe("ctx.db follows ananke.modules.yaml", () => {
  type Read = "get" | "select";
  type Write = Read | "insert" | "update" | "delete";

  test("billing writes its own entities and can only read customers", () => {
    type Db = SendInvoiceContext["db"];
    expectTypeOf<keyof Db["invoices"]>().toEqualTypeOf<Write>();
    expectTypeOf<keyof Db["plans"]>().toEqualTypeOf<Write>();
    expectTypeOf<keyof Db["customers"]>().toEqualTypeOf<Read>();
    expectTypeOf<keyof Db["users"]>().toEqualTypeOf<Read>();
    expectTypeOf<keyof Db["tenants"]>().toEqualTypeOf<Read>();
    const misuse = async (db: Db) => {
      // @ts-expect-error billing does not own Customer
      await db.customers.update({ name: "Ann" }, { name: "Bob" });
      // @ts-expect-error also not in a transaction
      await db.transaction((tx) => tx.customers.delete({ name: "Ann" }));
    };
    expectTypeOf(misuse).returns.resolves.toBeVoid();
  });

  test("a listener has the entities of its own module", () => {
    type Db = NotifyOnPaidContext["db"];
    expectTypeOf<keyof Db>().toEqualTypeOf<
      "customers" | "invoices" | "users" | "tenants" | "transaction"
    >();
    expectTypeOf<keyof Db["invoices"]>().toEqualTypeOf<Read>();
  });

  test("only the module that owns User can write users", () => {
    expectTypeOf<keyof GetOrderContext["db"]["users"]>().toEqualTypeOf<Write>();
    expectTypeOf<keyof AddCategoryContext["db"]["users"]>().toEqualTypeOf<Read>();
    expectTypeOf<keyof GetOrderContext["db"]["categories"]>().toEqualTypeOf<Read>();
    expectTypeOf<keyof AddCategoryContext["db"]["categories"]>().toEqualTypeOf<Write>();
  });

  test("a public endpoint only has global entities", () => {
    expectTypeOf<keyof ListPlansContext["db"]>().toEqualTypeOf<"plans" | "transaction">();
    expectTypeOf<keyof ListCategoriesContext["db"]>().toEqualTypeOf<"categories" | "transaction">();
  });
});
