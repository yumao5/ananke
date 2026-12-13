# Ananke language spec

Ananke has exactly six top-level declarations: `roles`, `entity`, `event`, `policy`, `endpoint` and `listener`. There is one way to write each thing. There is no expression evaluation, no macros and no metaprogramming; business logic lives in TypeScript handlers.

## 1. Full example

```ananke
roles { Owner Admin Member }

entity Customer tenant_scoped {
  name: String
  email: Email @unique
}

entity Invoice tenant_scoped {
  customer: Id<Customer> @index
  amount: Money
  status: Draft | Sent | Paid @default(Draft)
  note: Option<Text>
}

entity Plan global {
  code: String @unique
  monthly_price: Money
}

event InvoicePaid { invoice: Id<Invoice>, amount: Money }

policy can_manage_invoices = user.role in [Owner, Admin]
policy is_member = user.role in [Owner, Admin, Member]

endpoint send_invoice POST /invoices/:id/send
  policy can_manage_invoices
  input { id: Id<Invoice> }
  output Invoice
  errors NotFound | AlreadySent
  uses db, email

endpoint list_plans GET /plans
  public
  output List<Plan>
  uses db

endpoint mark_paid POST /invoices/:id/paid
  policy can_manage_invoices
  input { id: Id<Invoice> }
  output Invoice
  errors NotFound
  uses db
  emits InvoicePaid

listener notify_on_paid on InvoicePaid
  uses db, email
```

## 2. Lexical rules

These rules are what the lexer and parser implement. Every violation is reported as L001, with `message` naming what was expected and `fix` showing the correct form.

### Source files

- Files end in `.ananke` and are UTF-8. A byte-order mark is rejected.
- Line and column numbers start at 1. Columns count Unicode code points; a tab counts as one column.

### Whitespace and comments

- Spaces, tabs and newlines (`\n` or `\r\n`) only separate tokens. Newlines and indentation carry no meaning; the layout in the examples is the recommended style, not part of the grammar.
- A comment starts with `//` and runs to the end of the line. There are no block comments.

### Identifiers

- An identifier matches `[A-Za-z][A-Za-z0-9_]*`. Identifiers are case-sensitive.
- Names of roles, entities, events, union tags and errors are written in `PascalCase` (`Invoice`, `AlreadySent`).
- Names of fields, policies, endpoints and listeners are written in `snake_case` (`monthly_price`, `send_invoice`).
- The two naming styles are recommended, not checked.

### Keywords

These words are reserved and may not be used as names:

```text
roles entity event policy endpoint listener
tenant_scoped global public
input output errors uses emits on
user in and or not
true false
```

Type names (`String`, `Text`, `Int`, `Decimal`, `Bool`, `Timestamp`, `Date`, `Email`, `Money`, `Json`, `Option`, `List`, `Id`) and side-effect names (`db`, `email`, `http`, `clock`) are not keywords. An entity or event may not be named after a type, or `Tenant` or `User` (built in); that is L003. Fields may use these words, as in `email: Email`.

### Literals

- Integers: `0` or `[1-9][0-9]*`, with an optional leading `-`.
- Decimals: digits, `.`, digits (`12.50`), with an optional leading `-`.
- Strings: double-quoted, with escapes `\"`, `\\`, `\n` and `\t` only; a string may not span lines.
- Booleans: `true`, `false`.
- A union tag in `@default(...)` is written as its bare name: `@default(Draft)`.

### Punctuation

```text
{ } ( ) [ ] < > : , | = @ . ==
```

### HTTP methods and paths

- Methods are uppercase: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`.
- A path starts with `/` and is a single token with no spaces. Each segment is either a literal matching `[a-z0-9_-]+` or a parameter `:name` with `name` matching `[a-z][a-z0-9_]*`. A trailing `/` is not allowed, except for the root path `/`.

### Lists and separators

- `roles { ... }`: role names separated by whitespace, no commas.
- `entity ... { ... }`: one field per entry, `name: Type` followed by zero or more attributes, no commas.
- Record types in `event` payloads and `input`: fields separated by commas, `{ a: T, b: U }`; no trailing comma.
- `[ ... ]` in policies, and the lists after `uses` and `emits` (no brackets): items separated by commas; no trailing comma.
- Unions in field types and `errors`: tags separated by `|`.

### Clause order

Clauses must appear in this fixed order; each appears at most once. An out-of-order or repeated clause is L001, and the fix shows the clauses reordered.

| Declaration | Clauses, in order                                                         | Required                       |
| ----------- | ------------------------------------------------------------------------- | ------------------------------ |
| `endpoint`  | `policy <name>` or `public`, `input`, `output`, `errors`, `uses`, `emits` | `policy`/`public` and `output` |
| `listener`  | `uses`                                                                    | none                           |

`emits` takes a comma-separated list of event names. `uses` takes a comma-separated list of side effects.

### Policy expressions

```text
expr    := or
or      := and ("or" and)*
and     := not ("and" not)*
not     := "not" not | primary
primary := "user.role" "in" "[" Role ("," Role)* "]"
         | "user.role" "==" Role
         | "(" expr ")"
```

`not` binds tightest, then `and`, then `or`. Parentheses group.

## 3. Types

- Primitive types: `String`, `Text`, `Int`, `Decimal`, `Bool`, `Timestamp`, `Date`, `Email`, `Money` (integer minor units + currency code), `Json`
- Composite types: `Option<T>`, `List<T>`, `Id<EntityName>`
- Tagged unions: `Draft | Sent | Paid`, generated as a union of string literal types
- Field attributes: `@unique`, `@index`, `@default(value)`
- There is no null; a nullable field is always written `Option<T>`

How values look in TypeScript and JSON, and how they are stored:

| Type                      | Value                                               | PostgreSQL column                       |
| ------------------------- | --------------------------------------------------- | --------------------------------------- |
| `String`, `Text`, `Email` | string                                              | `text`                                  |
| `Int`                     | number, 32-bit                                      | `integer`                               |
| `Decimal`                 | string, so that no digits are lost: `"12.50"`       | `numeric`                               |
| `Bool`                    | boolean                                             | `boolean`                               |
| `Timestamp`               | ISO 8601 string; read back in UTC with milliseconds | `timestamp(3) with time zone`           |
| `Date`                    | string: `"2026-01-31"`                              | `date`                                  |
| `Money`                   | `{ "minor_units": 1250, "currency": "EUR" }`        | `jsonb`                                 |
| `Json`                    | object or array                                     | `jsonb`                                 |
| `Id<E>`                   | UUID string                                         | `uuid` with a foreign key, named `*_id` |
| `A \| B`                  | one of the tags, as a string                        | `text` with a check on the tags         |
| `List<T>`                 | array                                               | `jsonb`; not allowed for `List<Id<E>>`  |
| `Option<T>`               | `T` or `null`; may be left out of an `input`        | the column of `T`, nullable             |

## 4. Rules per declaration

- **roles**: exactly one per project; defines the values of the built-in `User.role`. The runtime provides two built-in entities, `Tenant` and `User`. Both have the automatic fields, and `User` also has `role`; a user belongs to one tenant.
- **entity**: must state `tenant_scoped` or `global`. `id`, `created_at` and `updated_at` are generated automatically, and `tenant_scoped` entities also get `tenant_id`; none of these may be written by hand. `@unique` on a `tenant_scoped` entity means unique within the tenant; on a `global` entity it means globally unique.
- **policy**: only predicates on `user`: `user.role in [...]`, `==`, `and`, `or`, `not`. Compiled to pure functions.
- **endpoint**: written `endpoint name METHOD path`. Must have exactly one of `policy name` or `public`. Every path parameter must appear in `input`, with type `Id<E>`, `Int` or `String`. `uses` declares the side effects it may use (`db`, `email`, `http`, `clock`); `emits` declares the events it may emit. Input and output types of a `public` endpoint may not reference `tenant_scoped` entities, and a `public` endpoint may not `emits` events.
- **event**: defines only the business payload. Tenant, actor, time and other context go in the event envelope added by the runtime, not in the payload.
- **listener**: written `listener name on Event`, also declaring side effects with `uses`. Its tenant context comes from the event envelope.

## 5. How side effects are enforced

The compiler generates a dedicated context type `ctx` for each endpoint and listener, containing only what it declared:

- Without `uses email`, `ctx.email` does not exist and `tsc` fails
- Without `emits X`, `ctx.emit` does not accept event `X`
- A `public` endpoint has no tenant context; its `ctx.db` exposes only `global` entities
- `ctx.db` is a tenant-filtered wrapper: reads and writes on `tenant_scoped` entities automatically add the `tenant_id` condition, and inserts fill it in. The raw Drizzle connection is never exposed to handlers

**A constrained interface is not a sandbox.** The types only constrain `ctx`; they cannot stop code from going around it. An import-boundary check (L041) is therefore enforced in `anankec check` and in CI. Files under `src/handlers/` may not:

- import anything except `@anankejs/runtime`, `zod`, `generated/context.ts`, `generated/types.ts`, other files in `src/handlers/` and `src/lib/`, and the Node.js modules `assert`, `buffer`, `crypto`, `path`, `url` and `util`. This rules out `drizzle-orm`, `pg`, `generated/schema.ts`, `node:fs` and `node:http`, for example
- use `import(...)`, or the names `fetch`, `process`, `require`, `globalThis`, `global`, `eval`, `Function`, `WebSocket`, `EventSource` and `XMLHttpRequest`

`src/lib/` holds only pure functions and follows the same rules. Test files are not checked.

These checks catch mistakes and shortcuts. They do not stop code that is written to get around them, because a handler runs in the same process as everything else:

| What                                                                   | Stopped by                                                               |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Using a side effect or an entity that is not declared                  | `tsc`                                                                    |
| Importing a database driver, or calling `fetch`                        | `anankec check` (L041)                                                   |
| Editing a security test or other generated code                        | `anankec check` (L051)                                                   |
| Reading rows of another tenant through `ctx.db`                        | the runtime and the security tests                                       |
| A reference to a row of another tenant                                 | the database (section 6)                                                 |
| Reaching a global through an object, such as `[].map.constructor(...)` | nothing; a person has to see it in review                                |
| Endless loops, or using all memory                                     | nothing                                                                  |
| Changing the checks themselves, `ananke.modules.yaml` or CI            | nothing in Ananke; only code owners and a protected branch on GitHub can |

So do not run handlers from people you do not trust, and review the code of agents like any other code.

What Ananke cannot know stays with the application:

- **Who the caller is.** An `AuthAdapter` gives the tenant, the user and the role, and Ananke trusts all three. `createDevAuth` is for development only
- **Which rows a role may use.** A policy only looks at the role. "Members see only their own invoices" is a condition in the handler, with a business test
- **What values mean.** `Money` accepts every code of three capital letters and any whole number, also a negative one. Which currencies exist, how many decimals they have and which amounts make sense is a check in the handler; the invoicing example has one in `src/lib/money.ts`
- **What leaves the database.** An email, an HTTP call or a log can contain data of the tenant; nothing checks who receives it
- **Global entities.** Every tenant can read them, so they must not contain data of a tenant
- **Everything around the application**: limits on requests, TLS, backups, and the access of people to the database

### Handlers

`anankec build` creates `src/handlers/<module>/<name>.ts` for each endpoint and listener, where the module is the directory of the declaration under `ananke/`. It never overwrites an existing file. The handler is the default export:

```ts
import { err, ok } from "@anankejs/runtime";
import type { MarkPaidHandler } from "../../../generated/context.ts";

const handler: MarkPaidHandler = async ({ id }, { db, emit }) => {
  const [paid] = await db.invoices.update({ id }, { status: "Paid" });
  if (paid === undefined) return err("NotFound");
  emit("InvoicePaid", { invoice: id, amount: paid.amount });
  return ok(paid);
};

export default handler;
```

An endpoint's handler gets the validated input and its `ctx`; a listener's handler gets the event with its envelope and its `ctx`. What can be on `ctx`:

| Name    | Present when                  | What it does                                      |
| ------- | ----------------------------- | ------------------------------------------------- |
| `user`  | the endpoint has a policy     | `tenantId`, `userId` and `role` of the caller     |
| `db`    | `uses db`                     | see section 7                                     |
| `email` | `uses email`                  | `send({ to, subject, text })`                     |
| `http`  | `uses http`                   | `fetch(url, init)`                                |
| `clock` | `uses clock`                  | `now()`                                           |
| `emit`  | the endpoint declares `emits` | `emit("InvoicePaid", payload)`, only those events |

### Requests

Every request goes through the same steps: authenticate, validate the input, check the policy, call the handler, validate the output. For GET and DELETE, inputs that are not in the path come from the query string; otherwise from the JSON body. In a URL, text, dates, ids and tags are written as they are, and other values as JSON: `?count=5&states=["Open"]`.

A success has status 200 and the output as JSON. Every other response is `{ "error": "AlreadySent", "message": "..." }`, with `issues` when the input is not valid.

## 6. Tenant isolation in the database

`WHERE tenant_id` alone is not enough: when tenant A creates an Invoice, its `customer` field could hold the id of a Customer belonging to tenant B. So the database enforces it too:

```sql
-- added to every tenant_scoped table
UNIQUE (tenant_id, id)

-- a tenant_scoped entity referencing another tenant_scoped entity gets a composite foreign key
FOREIGN KEY (tenant_id, customer_id) REFERENCES customers (tenant_id, id)

-- @unique on a tenant_scoped entity becomes unique within the tenant
UNIQUE (tenant_id, email)
```

A row that is still referenced cannot be deleted (`ON DELETE RESTRICT`). A `tenant_scoped` entity referencing a `global` entity uses an ordinary foreign key. When a composite foreign key is violated, the runtime maps it to a `NotFound` error and never exposes the raw database error to the caller.

## 7. Database access and transactions

`ctx.db` has one object per entity the endpoint may use, named like its table:

```ts
const invoice = await ctx.db.invoices.get(input.id); // null when the tenant has no such row
const drafts = await ctx.db.invoices.select({
  where: { status: ["Draft", "Sent"], created_at: { gte: "2026-01-01T00:00:00Z" } },
  orderBy: { created_at: "desc" },
  limit: 20,
});
const created = await ctx.db.invoices.insert({ customer, amount });
const sent = await ctx.db.invoices.update({ id: input.id, status: "Draft" }, { status: "Sent" });
const deleted = await ctx.db.invoices.delete({ id: input.id });
```

- A condition is a value, `null` for an empty field, a list of allowed values, or comparisons: `not`, `gt`, `gte`, `lt`, `lte`. All conditions must hold.
- `update` and `delete` need a condition and return the rows they changed, so an empty list means that nothing matched.
- `Money`, `Json` and `List<T>` fields cannot be used in conditions or for sorting.
- `Tenant` is read-only, and only the caller's own tenant is visible.

Every request and listener runs in one transaction. When the handler returns `err(...)` or throws, its writes are undone and its events discarded.

`ctx.db.transaction(async (tx) => { ... })` makes a part of the work atomic: when the function throws or returns `err(...)`, only that part is undone and the request can go on. `tx` has the same type as `ctx.db`, with exactly the same tenant filtering. Calls to `ctx.emit` inside it are discarded with it.

A failed statement fails the whole request, even if the handler catches the error. To handle an expected error, such as a duplicate email, run the statement in `ctx.db.transaction` and catch the error outside it.

Only the database is transactional: email and HTTP calls already made are not undone.

## 8. Event tenant context and reliability

The runtime wraps every event in an envelope. A listener's `ctx.db` takes its tenant from the envelope, not from the business payload:

```ts
type EventEnvelope<T> = {
  id: string;
  tenantId: string;
  actorId: string;
  occurredAt: string;
  payload: T;
};
```

Reliability limits:

- Events are dispatched only after the database transaction commits
- Dispatch is in-process only; a process crash loses events (at-most-once)
- A listener that throws does not affect the already-committed request; the error is logged and not retried

What this means for an application:

- A listener runs after the response can already have been sent, in a transaction of its own. The data may have changed since the event, so it reads the rows again and handles that they are gone
- Listeners of the same event do not wait for each other. When one fails, the others still run
- An event can be lost, but is never delivered twice. Use events for what may be missing once, such as a receipt by email. Work that must happen belongs in the handler, where it is saved or undone together with the rest
- With several server processes, the listeners run in the process that handled the request
- An email or HTTP call cannot be undone when the transaction fails afterwards, so make it the last step of a handler

How a side effect can go wrong, and what is left:

| What happens                                                      | Result                                                                                |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| The call fails, and the handler does not catch it                 | The request gets a 500 and its writes are undone                                      |
| The call succeeds, and then the commit fails or the process stops | The email is sent, the writes are gone. A caller who tries again sends a second one   |
| The call has no answer in time                                    | Unknown: it may have worked. Give the other side an id, so that it can ignore repeats |
| The process stops after the commit, before or during a listener   | The event is lost, or the listener has done a part of its side effects                |
| A listener fails                                                  | Its writes are undone, its calls are not, and it does not run again                   |

A durable queue is planned.

## 9. Module ownership

Ownership lives in a config file, `ananke.modules.yaml`:

```yaml
modules:
  customers:
    owns: [Customer]
  billing:
    owns: [Invoice, Payment]
    consumes: [Customer]
    publishes: [InvoicePaid]
  notification:
    consumes: [Invoice, Customer]
    subscribes: [InvoicePaid]
```

- `ananke/<module>/` holds that module's policies, endpoints and listeners; entities and events live in `ananke/contracts/`
- The generated `ctx.db` is per module: owned entities are read-write, `consumes` entities are read-only, all others are absent
- Every entity must be owned by exactly one module
- `Tenant` and `User` can be read in every module. A module that changes users lists `User` in `owns`; `Tenant` cannot be owned
- An endpoint may only use entities in `input` and `output` that its module owns or consumes (L060), and only emit events in `publishes` (L061). A listener needs its event in `subscribes` (L061)

The file has exactly this layout: modules indented by 2 spaces, lists by 4 spaces and in brackets. Empty lists can be left out, and `#` starts a comment. A project with entities must have the file.

### Contracts and generated files

`ananke.lock` has a hash of every file in `ananke/contracts/`. After an intended change, `anankec contract accept` updates it; until then `anankec check` reports L050. `anankec build` never updates the lock. The lock does not prove who accepted a change: that is the review by a code owner on GitHub.

`anankec check` also compares `generated/` with what `anankec build` would write now and reports every difference as L051. Both are checked once the declarations have no errors.

### Descriptions

`anankec build` also writes `ananke/<module>/MODULE.md` for every module: what it owns, reads, publishes, listens to and depends on, and its endpoints. L051 protects it like `generated/`. `anankec describe --json` prints the same for the whole project, with the fields of every entity and event, the roles of every policy, and the source line of every declaration.

`anankec add` writes declarations, after checking them: one with errors changes nothing. It adds what the declaration needs to `ananke.modules.yaml`, and updates `ananke.lock` when the command itself changed a contract and there were no other unaccepted changes. The business test that it creates calls the endpoint or emits the event, and fails until the handler is written.

### Client

`generated/client.ts` has a function for every endpoint and needs nothing from the runtime:

```ts
const api = createClient({ baseUrl: "https://api.example.com", token: () => session.token });
const result = await api.send_invoice({ id });
if (result.ok) show(result.value);
else if (result.error === "AlreadySent") showNotice(result.message);
```

A declared error or an error of the runtime is a result with `ok: false`. The function throws when there is no answer from the API, for example without a connection.

### Running an application

`anankec init` creates a project with one module, its tests and `src/main.ts`, which `pnpm dev` runs. `startDevServer` from `@anankejs/runtime/dev` is only for trying things out: it keeps the data in memory, creates a tenant with a user for each role, prints their tokens, prints emails instead of sending them, and only listens on `127.0.0.1`.

In production, an application calls `createApp` from `generated/routes.ts` with its own PostgreSQL connection, `AuthAdapter`, event bus and services, and gives `app.fetch` to an HTTP server.

## 10. Error to HTTP status mapping

| Case                                                                   | Status |
| ---------------------------------------------------------------------- | ------ |
| `NotFound`                                                             | 404    |
| Policy denied                                                          | 403    |
| Not authenticated                                                      | 401    |
| Input validation failed                                                | 422    |
| Any other declared error                                               | 409    |
| Unique value already taken, or deleting a row that is still referenced | 409    |
| Unexpected error                                                       | 500    |
