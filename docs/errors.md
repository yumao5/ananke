# Ananke error codes

`anankec check --json` prints an array; every item has a fixed shape:

```json
{
  "code": "L026",
  "severity": "error",
  "file": "ananke/billing/invoices.ananke",
  "line": 24,
  "col": 3,
  "symbol": "list_invoices",
  "message": "Public endpoint cannot reference tenant_scoped entity Invoice",
  "fix": "Replace `public` with `policy is_member`"
}
```

Each implemented code has a section below: the cause, a failing example and the same example fixed. `anankec explain <code>` prints that section straight from this file, and the tests check that every failing example reports its own code and nothing else, and that every fixed example has no errors.

| Code | Trigger                                                                   |
| ---- | ------------------------------------------------------------------------- |
| L001 | Syntax error                                                              |
| L002 | Unknown type, or reference to an undefined entity                         |
| L003 | Duplicate name                                                            |
| L010 | Entity declares neither tenant_scoped nor global                          |
| L011 | Hand-written automatic field (id, tenant_id, created_at, updated_at)      |
| L012 | Global entity references a tenant_scoped entity                           |
| L013 | roles missing or declared more than once                                  |
| L014 | Invalid field default (type mismatch, or tag not in the union)            |
| L015 | Unsupported attribute combination (e.g. Option<T> with @unique)           |
| L020 | Endpoint has neither policy nor public                                    |
| L021 | Reference to an undefined policy                                          |
| L022 | Path parameter missing from input                                         |
| L023 | Duplicate method + path                                                   |
| L024 | Policy uses a role that does not exist                                    |
| L025 | Endpoint has both public and policy                                       |
| L026 | Public endpoint input or output references a tenant_scoped entity         |
| L027 | Unknown side effect in uses                                               |
| L028 | Path parameter type is not Id<E>, Int or String                           |
| L030 | emits or listener references an undefined event                           |
| L031 | Public endpoint declares emits                                            |
| L040 | Endpoint or listener has no business test, or the test is still test.todo |
| L041 | Handler imports a forbidden module or uses a forbidden global             |
| L050 | ananke/contracts/ changed without running anankec contract accept         |
| L051 | File under generated/ edited by hand                                      |
| L060 | Module references an entity it neither owns nor consumes                  |
| L061 | Module emits or listens to an event not listed in publishes / subscribes  |
| L062 | Entity owned by no module, or by more than one                            |
| L063 | Declaration in the wrong directory, such as an entity outside contracts/  |

## L001: Syntax error

The file does not follow the grammar in `docs/spec.md`. `message` says what was expected at that position and `fix` shows the correct form. Other checks run only once every file parses, so fix L001 first.

Fails:

```ananke
roles { Owner Admin Member }
entity Customer tenant_scoped {
  name String
}
```

Fixed:

```ananke
roles { Owner Admin Member }
entity Customer tenant_scoped {
  name: String
}
```

## L002: Unknown type, or reference to an undefined entity

A type name is not a built-in type or a declared entity, or a type has the wrong arguments. Reference an entity from a field, an event or an `input` with `Id<Entity>`; the bare entity name is a type only in `output`. An entity cannot store `List<Id<E>>`, because the database could not check the references; declare an entity that links the two instead.

Fails:

```ananke
roles { Owner Admin Member }
entity Invoice tenant_scoped {
  customer: Id<Custmer>
}
entity Customer tenant_scoped {
  name: String
}
```

Fixed:

```ananke
roles { Owner Admin Member }
entity Invoice tenant_scoped {
  customer: Id<Customer>
}
entity Customer tenant_scoped {
  name: String
}
```

## L003: Duplicate name

Two things that share a namespace have the same name. Entities and events share one, and may not reuse a built-in name such as `Email`, `Tenant` or `User`. Endpoints and listeners share another, because each names a handler file. Policies, roles, the fields of one declaration and the items of one list must also be unique. Names that differ only in Ananke count too: `InvoiceItem` and `Invoice_item` would be the same table, and the fields `plan: Id<Plan>` and `plan_id` the same column.

Fails:

```ananke
roles { Owner Admin Member }
entity Customer tenant_scoped {
  name: String
  name: Text
}
```

Fixed:

```ananke
roles { Owner Admin Member }
entity Customer tenant_scoped {
  name: String
  notes: Text
}
```

## L010: Entity without a scope

Every entity states whether its rows belong to a tenant. Use `tenant_scoped` unless the data is shared by all tenants.

Fails:

```ananke
roles { Owner Admin Member }
entity Invoice {
  amount: Money
}
```

Fixed:

```ananke
roles { Owner Admin Member }
entity Invoice tenant_scoped {
  amount: Money
}
```

## L011: Hand-written automatic field

Ananke adds `id`, `tenant_id`, `created_at` and `updated_at` itself, so an entity may not declare them. An `Id<Tenant>` field is also rejected: a row already belongs to its tenant, and must not point at another one.

Fails:

```ananke
roles { Owner Admin Member }
entity Invoice tenant_scoped {
  id: String
  amount: Money
}
```

Fixed:

```ananke
roles { Owner Admin Member }
entity Invoice tenant_scoped {
  amount: Money
}
```

## L012: Global entity references a tenant_scoped entity

Rows of a `global` entity are visible to every tenant, so they may not point at one tenant's data. The built-in `Tenant` and `User` count as `tenant_scoped`.

Fails:

```ananke
roles { Owner Admin Member }
entity Customer tenant_scoped { name: String }
entity Plan global {
  customer: Id<Customer>
}
```

Fixed:

```ananke
roles { Owner Admin Member }
entity Customer tenant_scoped { name: String }
entity Plan tenant_scoped {
  customer: Id<Customer>
}
```

## L013: roles missing or declared more than once

A project has exactly one `roles` declaration. It defines the values of `user.role`.

Fails:

```ananke
entity Invoice tenant_scoped {
  amount: Money
}
```

Fixed:

```ananke
roles { Owner Admin Member }
entity Invoice tenant_scoped {
  amount: Money
}
```

## L014: Invalid field default

The value in `@default(...)` does not fit the field's type, or is not one of the union's tags. `Int` holds 32 bits. `Money`, `Json`, `Id<E>` and `List<T>` fields cannot have a default.

Fails:

```ananke
roles { Owner Admin Member }
entity Invoice tenant_scoped {
  status: Draft | Sent @default(Paid)
}
```

Fixed:

```ananke
roles { Owner Admin Member }
entity Invoice tenant_scoped {
  status: Draft | Sent @default(Draft)
}
```

## L015: Unsupported attribute combination

These do not work together: `@unique` on `Option<T>` (the database allows any number of empty values), `@unique` with `@default` (the second row would already collide), `@unique` with `@index` (a unique field is already indexed), `@unique` or `@index` on `List<T>` or `Json`, and the same attribute twice.

Fails:

```ananke
roles { Owner Admin Member }
entity Customer tenant_scoped {
  email: Option<Email> @unique
}
```

Fixed:

```ananke
roles { Owner Admin Member }
entity Customer tenant_scoped {
  email: Email @unique
}
```

## L020: Endpoint without access

Every endpoint says who may call it: `policy <name>`, or `public` for anyone, signed in or not.

Fails:

```ananke
roles { Owner Admin Member }
policy is_member = user.role in [Owner, Admin, Member]
entity Invoice tenant_scoped { amount: Money }
endpoint list_invoices GET /invoices
  output List<Invoice>
  uses db
```

Fixed:

```ananke
roles { Owner Admin Member }
policy is_member = user.role in [Owner, Admin, Member]
entity Invoice tenant_scoped { amount: Money }
endpoint list_invoices GET /invoices
  policy is_member
  output List<Invoice>
  uses db
```

## L021: Reference to an undefined policy

The endpoint names a policy that no file declares.

Fails:

```ananke
roles { Owner Admin Member }
policy is_member = user.role in [Owner, Admin, Member]
entity Invoice tenant_scoped { amount: Money }
endpoint list_invoices GET /invoices
  policy is_membr
  output List<Invoice>
```

Fixed:

```ananke
roles { Owner Admin Member }
policy is_member = user.role in [Owner, Admin, Member]
entity Invoice tenant_scoped { amount: Money }
endpoint list_invoices GET /invoices
  policy is_member
  output List<Invoice>
```

## L022: Path parameter missing from input

Every `:parameter` in the path must also be a field of `input`, which gives it a type.

Fails:

```ananke
roles { Owner Admin Member }
policy is_member = user.role in [Owner, Admin, Member]
entity Invoice tenant_scoped { amount: Money }
endpoint get_invoice GET /invoices/:id
  policy is_member
  output Invoice
```

Fixed:

```ananke
roles { Owner Admin Member }
policy is_member = user.role in [Owner, Admin, Member]
entity Invoice tenant_scoped { amount: Money }
endpoint get_invoice GET /invoices/:id
  policy is_member
  input { id: Id<Invoice> }
  output Invoice
```

## L023: Duplicate method and path

Two endpoints answer the same requests. Parameter names do not matter: `/invoices/:id` and `/invoices/:number` are the same path.

Fails:

```ananke
roles { Owner Admin Member }
policy is_member = user.role in [Owner, Admin, Member]
entity Invoice tenant_scoped { amount: Money }
endpoint list_invoices GET /invoices
  policy is_member
  output List<Invoice>
endpoint all_invoices GET /invoices
  policy is_member
  output List<Invoice>
```

Fixed:

```ananke
roles { Owner Admin Member }
policy is_member = user.role in [Owner, Admin, Member]
entity Invoice tenant_scoped { amount: Money }
endpoint list_invoices GET /invoices
  policy is_member
  output List<Invoice>
endpoint all_invoices GET /invoices/all
  policy is_member
  output List<Invoice>
```

## L024: Policy uses a role that does not exist

The policy tests for a role that is not in `roles`.

Fails:

```ananke
roles { Owner Admin Member }
policy can_manage = user.role in [Owner, Admn]
```

Fixed:

```ananke
roles { Owner Admin Member }
policy can_manage = user.role in [Owner, Admin]
```

## L025: Endpoint has both public and policy

`public` lets anyone in, which would make the policy meaningless. Keep one of them.

Fails:

```ananke
roles { Owner Admin Member }
policy is_member = user.role in [Owner, Admin, Member]
entity Invoice tenant_scoped { amount: Money }
endpoint list_invoices GET /invoices
  policy is_member
  public
  output List<Invoice>
```

Fixed:

```ananke
roles { Owner Admin Member }
policy is_member = user.role in [Owner, Admin, Member]
entity Invoice tenant_scoped { amount: Money }
endpoint list_invoices GET /invoices
  policy is_member
  output List<Invoice>
```

## L026: Public endpoint references a tenant_scoped entity

A `public` endpoint has no tenant, so its `input` and `output` may not mention tenant data, not even as `Id<E>`. The built-in `Tenant` and `User` count as `tenant_scoped`.

Fails:

```ananke
roles { Owner Admin Member }
policy is_member = user.role in [Owner, Admin, Member]
entity Invoice tenant_scoped { amount: Money }
endpoint list_invoices GET /invoices
  public
  output List<Invoice>
```

Fixed:

```ananke
roles { Owner Admin Member }
policy is_member = user.role in [Owner, Admin, Member]
entity Invoice tenant_scoped { amount: Money }
endpoint list_invoices GET /invoices
  policy is_member
  output List<Invoice>
```

## L027: Unknown side effect in uses

The side effects are `db`, `email`, `http` and `clock`.

Fails:

```ananke
roles { Owner Admin Member }
policy is_member = user.role in [Owner, Admin, Member]
entity Invoice tenant_scoped { amount: Money }
endpoint list_invoices GET /invoices
  policy is_member
  output List<Invoice>
  uses database
```

Fixed:

```ananke
roles { Owner Admin Member }
policy is_member = user.role in [Owner, Admin, Member]
entity Invoice tenant_scoped { amount: Money }
endpoint list_invoices GET /invoices
  policy is_member
  output List<Invoice>
  uses db
```

## L028: Unsupported path parameter type

A path parameter is text in a URL, so its `input` type must be `Id<E>`, `Int` or `String`.

Fails:

```ananke
roles { Owner Admin Member }
policy is_member = user.role in [Owner, Admin, Member]
entity Invoice tenant_scoped { amount: Money }
endpoint get_invoice GET /invoices/:id
  policy is_member
  input { id: Option<Id<Invoice>> }
  output Invoice
```

Fixed:

```ananke
roles { Owner Admin Member }
policy is_member = user.role in [Owner, Admin, Member]
entity Invoice tenant_scoped { amount: Money }
endpoint get_invoice GET /invoices/:id
  policy is_member
  input { id: Id<Invoice> }
  output Invoice
```

## L030: Reference to an undefined event

`emits` or a listener names an event that no file declares.

Fails:

```ananke
roles { Owner Admin Member }
event InvoicePaid { amount: Money }
listener notify_on_paid on InvoicePayed
  uses email
```

Fixed:

```ananke
roles { Owner Admin Member }
event InvoicePaid { amount: Money }
listener notify_on_paid on InvoicePaid
  uses email
```

## L031: Public endpoint declares emits

An event carries the tenant of the request that emitted it, and a `public` endpoint has none.

Fails:

```ananke
roles { Owner Admin Member }
policy is_member = user.role in [Owner, Admin, Member]
event Visited { page: String }
endpoint visit POST /visits
  public
  input { page: String }
  output Json
  emits Visited
```

Fixed:

```ananke
roles { Owner Admin Member }
policy is_member = user.role in [Owner, Admin, Member]
event Visited { page: String }
endpoint visit POST /visits
  policy is_member
  input { page: String }
  output Json
  emits Visited
```

## L040: Endpoint or listener has no business test

Every endpoint and listener needs a test of what it does in `src/handlers/<module>/<name>.test.ts`. `anankec build` creates the file with a `test.todo`; replace that with a real test. A test that is `todo` or `skip` does not count. The tests in `generated/tests/` only check access and tenant isolation.

Fails:

```ts
import { describe, test } from "vitest";

describe("send_invoice", () => {
  test.todo("does what the business needs");
});
```

Fixed:

```ts
import { describe, expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

describe("send_invoice", () => {
  test("marks the invoice as sent", async () => {
    const app = await createTestApp();
    const { users, rows } = await app.createTenant();
    const result = await app.call("send_invoice", users.Owner, { id: rows.Invoice.id });
    expect(result).toMatchObject({ status: 200, body: { status: "Sent" } });
  });
});
```

## L041: Handler imports a forbidden module or uses a forbidden global

Files in `src/handlers/` and `src/lib/` reach the outside world only through `ctx`, so that tenant isolation and `uses` cannot be bypassed. They may import:

- `@anankejs/runtime` and `zod`
- `generated/context.ts` and `generated/types.ts`
- other files in `src/handlers/` and `src/lib/`, except tests
- these Node.js modules: `assert`, `buffer`, `crypto`, `path`, `url`, `util`

They may not use `fetch`, `process`, `require`, `import(...)`, `globalThis`, `eval` and similar globals, also not as the name of a variable. Test files are not checked.

Fails:

```ts
import { eq } from "drizzle-orm";
import { ok } from "@anankejs/runtime";
import type { SyncRatesHandler } from "../../../generated/context.ts";

const handler: SyncRatesHandler = async () => {
  const response = await fetch("https://rates.example.com");
  return ok(await response.json());
};

export default handler;
```

Fixed:

```ts
import { ok } from "@anankejs/runtime";
import type { SyncRatesHandler } from "../../../generated/context.ts";

// The declaration has `uses http`.
const handler: SyncRatesHandler = async (_input, { http }) => {
  const response = await http.fetch("https://rates.example.com");
  return ok(await response.json());
};

export default handler;
```

## L050: Contract changed without being accepted

The files in `ananke/contracts/` are what modules agree on, so a change to them needs the approval of a person. `ananke.lock` has a hash of each file. Any difference is an error, also a new or removed file and a changed comment.

If the change was not intended, undo it. If it was, run `anankec contract accept` and commit `ananke.lock` together with the contract; `CODEOWNERS` then asks a person to review both. After a merge conflict in `ananke.lock`, also run `anankec contract accept`.

Fails:

```sh
echo 'event InvoiceVoided {}' >> ananke/contracts/contracts.ananke
anankec build
anankec check
```

Fixed:

```sh
anankec contract accept
anankec check
```

## L051: Generated file edited by hand or out of date

Only `anankec build` writes `generated/` and the `MODULE.md` of each module. The check compares the files with what a build would write now, so it also finds a forgotten build, a deleted file and a file that does not belong there. `generated/manifest.json` has a hash of each file, which tells an edited file from one that is out of date.

To change generated code, change the `.ananke` files or `ananke.modules.yaml`; to change behavior, change the handlers. After a merge conflict in `generated/`, run `anankec build`.

A build removes the files of the last build that the declarations no longer need. When one of them was edited, the build keeps it, reports L051 and exits with 1; everything else is written. Move the file elsewhere to keep the changes, or delete it.

Fails:

```sh
echo '// my change' >> generated/routes.ts
anankec check
```

Fixed:

```sh
anankec build
anankec check
```

## L060: Module uses an entity that it neither owns nor consumes

The `input` and `output` of an endpoint may only contain entities, or ids of entities, that its module lists in `owns` or `consumes`. `Tenant` and `User` are available to every module. `ctx.db` has the same entities: those in `owns` can be changed, those in `consumes` can only be read.

Fails:

```yaml
# ananke.modules.yaml
modules:
  customers:
    owns: [Customer]
  billing:
    owns: [Invoice]
```

```ananke
// ananke/contracts/contracts.ananke
roles { Owner Admin Member }
entity Customer tenant_scoped { name: String }
entity Invoice tenant_scoped { customer: Id<Customer> }
event InvoicePaid { invoice: Id<Invoice> }
```

```ananke
// ananke/billing/invoices.ananke
policy is_member = user.role in [Owner, Admin, Member]
endpoint get_customer GET /customers/:id
  policy is_member
  input { id: Id<Customer> }
  output Customer
  errors NotFound
  uses db
```

Fixed:

```yaml
# ananke.modules.yaml
modules:
  customers:
    owns: [Customer]
  billing:
    owns: [Invoice]
    consumes: [Customer]
```

```ananke
// ananke/contracts/contracts.ananke
roles { Owner Admin Member }
entity Customer tenant_scoped { name: String }
entity Invoice tenant_scoped { customer: Id<Customer> }
event InvoicePaid { invoice: Id<Invoice> }
```

```ananke
// ananke/billing/invoices.ananke
policy is_member = user.role in [Owner, Admin, Member]
endpoint get_customer GET /customers/:id
  policy is_member
  input { id: Id<Customer> }
  output Customer
  errors NotFound
  uses db
```

## L061: Module does not publish or subscribe to an event

An event in `emits` must be in `publishes` of the module, and the event of a `listener` in `subscribes`.

Fails:

```yaml
# ananke.modules.yaml
modules:
  customers:
    owns: [Customer]
  billing:
    owns: [Invoice]
```

```ananke
// ananke/contracts/contracts.ananke
roles { Owner Admin Member }
entity Customer tenant_scoped { name: String }
entity Invoice tenant_scoped { customer: Id<Customer> }
event InvoicePaid { invoice: Id<Invoice> }
```

```ananke
// ananke/billing/invoices.ananke
policy is_owner = user.role == Owner
endpoint mark_paid POST /invoices/:id/paid
  policy is_owner
  input { id: Id<Invoice> }
  output Invoice
  errors NotFound
  uses db
  emits InvoicePaid
```

Fixed:

```yaml
# ananke.modules.yaml
modules:
  customers:
    owns: [Customer]
  billing:
    owns: [Invoice]
    publishes: [InvoicePaid]
```

```ananke
// ananke/contracts/contracts.ananke
roles { Owner Admin Member }
entity Customer tenant_scoped { name: String }
entity Invoice tenant_scoped { customer: Id<Customer> }
event InvoicePaid { invoice: Id<Invoice> }
```

```ananke
// ananke/billing/invoices.ananke
policy is_owner = user.role == Owner
endpoint mark_paid POST /invoices/:id/paid
  policy is_owner
  input { id: Id<Invoice> }
  output Invoice
  errors NotFound
  uses db
  emits InvoicePaid
```

## L062: Entity without exactly one owner

Every entity is in `owns` of exactly one module in `ananke.modules.yaml`, the only one that can change its rows. `Tenant` cannot be owned. A module that changes users lists `User` in `owns`.

Fails:

```yaml
# ananke.modules.yaml
modules:
  customers:
    owns: [Customer]
  billing:
    consumes: [Customer]
```

```ananke
// ananke/contracts/contracts.ananke
roles { Owner Admin Member }
entity Customer tenant_scoped { name: String }
entity Invoice tenant_scoped { customer: Id<Customer> }
```

Fixed:

```yaml
# ananke.modules.yaml
modules:
  customers:
    owns: [Customer]
  billing:
    owns: [Invoice]
    consumes: [Customer]
```

```ananke
// ananke/contracts/contracts.ananke
roles { Owner Admin Member }
entity Customer tenant_scoped { name: String }
entity Invoice tenant_scoped { customer: Id<Customer> }
```

## L063: Declaration in the wrong directory

`roles`, entities and events are in `ananke/contracts/`, where L050 protects them. Endpoints and listeners are in `ananke/<module>/`, which decides what they may use. Policies can be in either.

Fails:

```yaml
# ananke.modules.yaml
modules:
  billing:
    owns: [Plan]
```

```ananke
// ananke/contracts/roles.ananke
roles { Owner Admin Member }
```

```ananke
// ananke/billing/plans.ananke
entity Plan global { code: String }
endpoint list_plans GET /plans
  public
  output List<Plan>
  uses db
```

Fixed:

```yaml
# ananke.modules.yaml
modules:
  billing:
    owns: [Plan]
```

```ananke
// ananke/contracts/contracts.ananke
roles { Owner Admin Member }
entity Plan global { code: String }
```

```ananke
// ananke/billing/plans.ananke
endpoint list_plans GET /plans
  public
  output List<Plan>
  uses db
```
