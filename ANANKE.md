# ANANKE.md: manual for coding agents

For anankec 0.1.0-alpha.0. `anankec docs --agent` prints this file. Run `anankec` as `pnpm exec anankec`, in the project root.

Ananke declares the API of a multi-tenant SaaS backend: data, permissions, endpoints and events. `anankec` checks the declarations and generates the database schema, routes, types, a client and security tests. You write the business logic as TypeScript handlers. A tenant is one customer organization; its data is never visible to another one, and Ananke takes care of that.

## How to work

1. `anankec describe --json` shows what exists: modules, entities, endpoints, events, and who owns what.
2. Add declarations with `anankec add`, or edit the `.ananke` files and run `anankec build`.
3. Write the handlers in `src/handlers/<module>/<name>.ts` and a real business test next to each, in `<name>.test.ts`.
4. Run `anankec check` after every change. Every error has a `Fix:` that you can apply as it is.
5. Finish with `pnpm verify`, which runs `anankec check`, `tsc` and all tests.

```sh
anankec add module billing
anankec add entity Invoice "customer: Id<Customer> @index" "amount: Money" --module billing
anankec add endpoint get_invoice GET /invoices/:id --module billing --policy is_member \
  --input "id: Id<Invoice>" --output Invoice --errors NotFound --uses db
anankec add listener send_receipt --on InvoicePaid --module billing --uses "db, email"
```

`anankec add` also updates `ananke.modules.yaml` and creates the handler and a first test, which fails until you write the handler.

Always:

1. Give every endpoint `policy <name>` or `public`, and every entity `tenant_scoped` or `global`. Choose `tenant_scoped` unless all tenants share the same rows.
2. Get everything from `ctx`: `db`, `email`, `http`, `clock`, `emit`, `user`. Declare it with `uses` or `emits` first.
3. Return expected failures as `err("Name")`, with the name listed in `errors`.
4. Run `anankec build` after you edit an `.ananke` file or `ananke.modules.yaml`.
5. Test the result, the rows that changed and every declared error.

Never:

1. Edit `generated/`, `MODULE.md` or `ananke.lock` by hand. L051 and L050 report it.
2. Import a database library, `node:fs` or `generated/schema.ts` in a handler, or use `fetch`, `process` or `Date.now()` there. `new Date()` is also wrong: use `clock.now()`.
3. Filter by `tenant_id` or set it. `ctx.db` does both.
4. Weaken a policy, or make an endpoint `public`, only to get rid of an error.
5. Change `ananke/contracts/` without need. If the task needs it, run `anankec contract accept` and say so: a person must review it.

## Files

| Path                               | Contents                                               | Written by                |
| ---------------------------------- | ------------------------------------------------------ | ------------------------- |
| `ananke/contracts/*.ananke`        | `roles`, entities, events                              | you, with review          |
| `ananke/<module>/*.ananke`         | policies, endpoints, listeners                         | you                       |
| `ananke.modules.yaml`              | what each module owns, reads, publishes and listens to | you                       |
| `src/handlers/<module>/<name>.ts`  | the handler of an endpoint or listener                 | you                       |
| `src/lib/*.ts`                     | pure functions that handlers share                     | you                       |
| `generated/`, `ananke/*/MODULE.md` | code, client, OpenAPI, security tests, module notes    | `anankec build`           |
| `ananke.lock`                      | hashes of the contracts                                | `anankec contract accept` |

## Syntax

```text
roles { Owner Member }                          exactly once per project, no commas
entity Name tenant_scoped { field: Type @attribute ... }     or global; no commas between fields
event Name { field: Type, field: Type }         commas
policy name = user.role in [Owner, Member]      also ==, and, or, not, ( )
endpoint name METHOD /path/:param               clauses in exactly this order:
  policy name                                   or public
  input { param: Id<Name>, field: Type }        every path parameter must be in it
  output Type
  errors NotFound | Other
  uses db, email, http, clock
  emits Event, Event
listener name on Event
  uses db, email
```

- Types: `String`, `Text`, `Int`, `Decimal`, `Bool`, `Timestamp`, `Date`, `Email`, `Money`, `Json`, `Id<Entity>`, `List<T>`, `Option<T>`, and tags such as `Draft | Sent`. There is no null: use `Option<T>`. There are no nested objects.
- Attributes: `@unique` (within the tenant), `@index`, `@default(value)`. A tag is written without quotes: `@default(Draft)`.
- Automatic fields, never declared: `id`, `created_at`, `updated_at`, and `tenant_id`. `Tenant` and `User` are built in; `Id<User>` works.
- Entities, events, roles, tags and errors are `PascalCase`; the rest is `snake_case`. Comments start with `//`.
- In TypeScript: `Money` is `{ minor_units: 1250, currency: "EUR" }` for 12.50 EUR. `Decimal` is a string, `Timestamp` an ISO string, `Date` is `"2026-01-31"`. `Option<T>` is `T | null`, and may be left out of an input.
- A `public` endpoint has no user and no tenant. It can only use `global` entities, and cannot emit events.
- GET and DELETE read their input from the path and the query string, the others from the path and a JSON body.

## A complete example

```yaml
# ananke.modules.yaml
modules:
  customers:
    owns: [Customer]
  billing:
    owns: [Invoice]
    consumes: [Customer]
    publishes: [InvoicePaid]
  notification:
    consumes: [Customer, Invoice]
    subscribes: [InvoicePaid]
```

```ananke
// ananke/contracts/contracts.ananke
roles { Owner Member }

entity Customer tenant_scoped {
  name: String
  email: Email @unique
}

entity Invoice tenant_scoped {
  customer: Id<Customer> @index
  amount: Money
  status: Sent | Paid @default(Sent)
}

event InvoicePaid { invoice: Id<Invoice> }
```

```ananke
// ananke/billing/billing.ananke
policy is_owner = user.role == Owner

endpoint mark_paid POST /invoices/:id/paid
  policy is_owner
  input { id: Id<Invoice> }
  output Invoice
  errors NotFound | AlreadyPaid
  uses db
  emits InvoicePaid
```

```ananke
// ananke/notification/notification.ananke
listener send_receipt on InvoicePaid
  uses db, email
```

```ts
// src/handlers/billing/mark_paid.ts
import { err, ok } from "@anankejs/runtime";
import type { MarkPaidHandler } from "../../../generated/context.ts";

const handler: MarkPaidHandler = async ({ id }, { db, emit }) => {
  // Checks and changes in one step, so that two requests cannot both do it.
  const [paid] = await db.invoices.update({ id, status: "Sent" }, { status: "Paid" });
  if (paid === undefined) {
    return err((await db.invoices.get(id)) === null ? "NotFound" : "AlreadyPaid");
  }
  emit("InvoicePaid", { invoice: id });
  return ok(paid);
};

export default handler;
```

```ts
// src/handlers/notification/send_receipt.ts
import type { SendReceiptHandler } from "../../../generated/context.ts";

const handler: SendReceiptHandler = async ({ payload }, { db, email }) => {
  const invoice = await db.invoices.get(payload.invoice);
  const customer = invoice === null ? null : await db.customers.get(invoice.customer);
  if (customer === null) return;
  await email.send({
    to: customer.email,
    subject: "Receipt",
    text: `Thank you, ${customer.name}.`,
  });
};

export default handler;
```

```ts
// src/handlers/billing/mark_paid.test.ts
import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("mark_paid", () => {
  test("marks the invoice as paid, once", async () => {
    const { id: tenant, users, rows } = await app.createTenant();
    const { id } = rows.Invoice;
    const first = await app.call("mark_paid", users.Owner, { id });
    expect(first).toMatchObject({ status: 200, body: { id, status: "Paid" } });
    const saved = await app.inTenant(tenant, (db) => db.invoices.get(id));
    expect(saved?.status).toBe("Paid");
    const second = await app.call("mark_paid", users.Owner, { id });
    expect(second).toMatchObject({ status: 409, body: { error: "AlreadyPaid" } });
  });

  test("an unknown invoice is not found", async () => {
    const { users } = await app.createTenant();
    const result = await app.call("mark_paid", users.Owner, { id: crypto.randomUUID() });
    expect(result).toMatchObject({ status: 404, body: { error: "NotFound" } });
  });
});
```

```ts
// src/handlers/notification/send_receipt.test.ts
import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("send_receipt emails the customer", async () => {
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  await app.emit("InvoicePaid", users.Owner, { invoice: rows.Invoice.id });
  expect(app.logged).toEqual([]);
  expect(app.services.emails).toMatchObject([{ to: rows.Customer.email, subject: "Receipt" }]);
});
```

## Handlers

An endpoint's handler gets `(input, ctx)` and returns `ok(output)` or `err("Name")`. A listener's handler gets `(event, ctx)`, with `event.payload`, and returns nothing. The types in `generated/context.ts` are exact: what you did not declare is not there.

`ctx.db` has one object per entity, named like its table: `Invoice` is `db.invoices`, `Category` is `db.categories`. Entities of other modules only have `get` and `select`.

```ts
await db.invoices.get(id); // the row or null
await db.invoices.select({
  where: { status: ["Draft", "Sent"], due_on: { lt: "2026-01-31" }, note: null },
  orderBy: { created_at: "desc", id: "asc" },
  limit: 20,
  offset: 0,
});
await db.invoices.insert({ customer, amount }); // the new row
await db.invoices.update({ id }, { status: "Paid" }); // the changed rows; [] when none matched
await db.invoices.delete({ id }); // the deleted rows
```

- Comparisons are `not`, `gt`, `gte`, `lt` and `lte`. `Money`, `Json` and `List` fields cannot be in `where` or `orderBy`.
- A request is one transaction. `err(...)` and exceptions undo all its writes and events. Emails and HTTP calls cannot be undone, so do them last.
- A failed statement, such as a duplicate `@unique` value, fails the whole request with 409 `Conflict`. To handle it, run the statement in `db.transaction(async (tx) => ...)` and catch the `AnankeError` outside.
- Listeners run after the commit and can be lost in a crash. What must happen belongs in the handler.

## Tests

- `createTestApp()` gives a database in memory. `app.createTenant()` gives `id`, `users.<Role>` and `rows.<Entity>`, one row of every entity.
- `app.call(name, user, input)` returns `{ status, body }`; `user` is `null` without signing in. It waits for the listeners.
- `app.emit(event, user, payload)` runs the listeners. Their errors are in `app.logged`.
- `app.inTenant(id, (db) => ...)` reads and writes every table, to prepare and to check.
- `app.services.emails` has the sent emails. Replace `app.services.http.fetch` and `app.services.clock.now` as you need.
- Statuses: 200, 401 without signing in, 403 policy, 404 `NotFound`, 409 any other declared error, 422 invalid input, 500 unexpected error.
- The security tests in `generated/tests/` already check 401, 403, 422 and tenant isolation. Do not repeat them.

## Modules

Every entity has exactly one owner, the only module that can change it. Others list it in `consumes` to read it. A module lists the events it emits in `publishes`, and those it listens to in `subscribes`. The file has exactly the layout of the example above, with lists in brackets.

To change data of another module, emit an event that it listens to, or add an endpoint to that module.

## Error codes

`anankec explain <code>` shows an example of the fix.

| Code       | Meaning                                                                                    |
| ---------- | ------------------------------------------------------------------------------------------ |
| L001       | Syntax: often a comma, the order of clauses, or a reserved word as a name                  |
| L002, L003 | Unknown type or entity; duplicate name                                                     |
| L010–L012  | Entity without scope, automatic field declared, `global` entity that references a tenant's |
| L013       | `roles` missing or declared twice                                                          |
| L014, L015 | Wrong `@default` value or combination of attributes                                        |
| L020–L028  | Endpoint: access, policy, path parameters, `uses`, or `public` with tenant data            |
| L030, L031 | Unknown event; `public` endpoint with `emits`                                              |
| L040       | Business test is missing or still `test.todo`                                              |
| L041       | Handler imports or uses something forbidden                                                |
| L050       | Contract changed: undo it, or `anankec contract accept` and ask for a review               |
| L051       | `generated/` edited or out of date: `anankec build`                                        |
| L060       | Module uses an entity that it does not own or consume                                      |
| L061       | Event missing in `publishes` or `subscribes`                                               |
| L062       | Entity without exactly one owner                                                           |
| L063       | Declaration in the wrong directory                                                         |

## Recipes

`anankec docs` lists small complete examples, and `anankec docs <recipe>` prints one: CRUD, transactions, events, public endpoints, another module's data, HTTP calls, time, errors, paginated lists and new modules.
