<p align="center">
  <img src="docs/assets/banner.svg" alt="Ananke" width="100%">
</p>

<h3 align="center">Declare your SaaS backend. Let the compiler guard the tenants.</h3>

<p align="center">
  <a href="https://github.com/yumao5/ananke/actions/workflows/verify.yml"><img src="https://github.com/yumao5/ananke/actions/workflows/verify.yml/badge.svg" alt="CI status"></a>
</p>

<p align="center">
  <a href="#quickstart">Quickstart</a> ·
  <a href="ANANKE.md">Agent manual</a> ·
  <a href="docs/spec.md">Language spec</a> ·
  <a href="docs/errors.md">Error codes</a> ·
  <a href="docs/recipes">Recipes</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

---

Ananke is a small declaration language for multi-tenant SaaS backends. You declare entities, policies and endpoints in `.ananke` files; business logic stays in TypeScript handlers. The compiler, `anankec`, generates the backend around them (Hono + Drizzle + zod) and rejects missing tenant isolation and missing authorization checks at compile time.

> [!NOTE]
> Ananke is an alpha, not ready for production. Any version can change the language and the generated code; the [changelog](CHANGELOG.md) says what to do about it.

## Quickstart

You need Node.js 22.18+ and pnpm. These commands create a notes API in a new directory, with two endpoints, a tenant-scoped database and a test suite. You do not need a checkout of this repository.

```sh
pnpm dlx @anankejs/compiler@alpha init my-notes
cd my-notes
pnpm install
pnpm verify
pnpm dev
```

The dev server runs in memory and prints a token for each role. Use one as a bearer token at `http://127.0.0.1:3000` to try `POST /notes` with `{"text":"First note"}`, then `GET /notes` to read it back. Stop the server with Ctrl+C before continuing.

For a larger example, clone this repository, run `pnpm install` in its root, and then `pnpm verify` and `pnpm dev` in [examples/invoicing](examples/invoicing). It covers customers, invoices, payments and receipts across three modules, with amounts in EUR, GBP and USD.

## A taste of Ananke

```ananke
roles { Owner Admin Member }

entity Invoice tenant_scoped {
  amount: Money
  status: Draft | Sent | Paid @default(Draft)
}

policy can_manage_invoices = user.role in [Owner, Admin]

endpoint send_invoice POST /invoices/:id/send
  policy can_manage_invoices
  input { id: Id<Invoice> }
  output Invoice
  errors NotFound | AlreadySent
  uses db, email
```

What each line gives you:

| You write                    | Ananke enforces                                                          |
| ---------------------------- | ------------------------------------------------------------------------ |
| `tenant_scoped`              | Every query is filtered by tenant, backed by composite foreign keys      |
| `policy can_manage_invoices` | No endpoint compiles without a policy or an explicit `public`            |
| `input` and `output`         | Both are validated at runtime and typed in the handler                   |
| `uses db, email`             | The handler's `ctx` has the database and email, and no other side effect |

## Errors that say how to fix them

Every error has an exact position and a concrete fix, so people and coding agents can act on it directly. This is what `anankec check --json` reports for a public endpoint that returns tenant data:

```json
[
  {
    "code": "L026",
    "severity": "error",
    "file": "ananke/billing/invoices.ananke",
    "line": 12,
    "col": 15,
    "symbol": "list_invoices",
    "message": "Public endpoint cannot reference `Invoice`, which belongs to a tenant",
    "fix": "Replace `public` with `policy can_manage_invoices`"
  }
]
```

Run `pnpm exec anankec explain L026` for a failing example and its correction. See the [error reference](docs/errors.md) for all codes.

## Add an endpoint

In `my-notes`, use the existing `is_member` policy to let members read one note by ID.

```sh
pnpm exec anankec add endpoint get_note GET /notes/:id \
  --module notes --policy is_member \
  --input "id: Id<Note>" --output Note --errors NotFound --uses db
```

`anankec add` updates the declaration, rebuilds the API and creates a handler and a failing test. Replace `src/handlers/notes/get_note.ts` with this implementation.

```ts
import { err, ok } from "@anankejs/runtime";
import type { GetNoteHandler } from "../../../generated/context.ts";

const handler: GetNoteHandler = async ({ id }, { db }) => {
  const note = await db.notes.get(id);
  return note === null ? err("NotFound") : ok(note);
};

export default handler;
```

The database already scopes the lookup to the caller's tenant. To test that guarantee, add these lines after the success assertion in `get_note.test.ts`.

```ts
const other = await app.createTenant();
const hidden = await app.call("get_note", other.users.Owner, { id: tenant.rows.Note.id });
expect(hidden).toMatchObject({ status: 404, body: { error: "NotFound" } });
```

Run `pnpm verify` to check declarations, types and tests. If you edit `.ananke` files or `ananke.modules.yaml` directly, run `pnpm exec anankec build` first.

## Working with coding agents

`anankec init` creates `AGENTS.md`, `CLAUDE.md` and a Claude Code skill. They point agents to the [Ananke manual](ANANKE.md). In an existing app, start from the project root.

| Task                                                  | Command                                                         |
| ----------------------------------------------------- | --------------------------------------------------------------- |
| Read the manual for the installed compiler            | `pnpm exec anankec docs --agent`                                |
| Inspect modules, ownership and API declarations       | `pnpm exec anankec describe --json`                             |
| List [recipes](docs/recipes) or read one              | `pnpm exec anankec docs` or `pnpm exec anankec docs pagination` |
| See how to add a module, entity, endpoint or listener | `pnpm exec anankec --help`                                      |
| Get diagnostics and suggested fixes                   | `pnpm exec anankec check --json`                                |

Keep business logic and tests in `src/handlers/`. Leave `generated/` and `MODULE.md` to the compiler. For intentional edits to `ananke/contracts/`, run `pnpm exec anankec contract accept` and have a person review the declarations and `ananke.lock` together.

## What works, and what does not yet

Works today:

- Tenant isolation and authorization, checked when you compile and covered by generated security tests
- Types, validation, database schema, routes, a typed client and an OpenAPI description, all from the declarations
- Ownership between modules, and a lock file for the contracts they share
- A manual, recipes and scaffolding for coding agents

Planned:

- A comparison of agents with and without Ananke
- Tests against a real PostgreSQL server, sign-in for production, and events that survive a restart

The [help desk](examples/helpdesk), a larger example, lists [what it had to work around](examples/helpdesk/GAPS.md), such as search, files and scheduled jobs.

Some things stay with your application, such as who the caller is, which rows a role may see, and what happens when an email fails halfway. The [language spec](docs/spec.md) lists them, and the limits of events. The compiler is not a sandbox: do not run handlers from people you do not trust.

## Development

You need Node 22.18 or later and pnpm.

```bash
pnpm install
pnpm verify   # type-check, lint and test
```

The packages run straight from their TypeScript source here. They are only built when they are packed; `pnpm test:packages` installs the result in a directory outside the repository and tries it. A project that you create with `pnpm exec anankec init <path>` from this checkout links to its packages, so that you can try your changes.

```text
packages/compiler   anankec: parser, checks and code generation
packages/runtime    library for the generated code: tenant-scoped database, events, auth
examples/           invoicing: customers, invoices, payments and receipts in three modules
                    helpdesk: tickets, files, search and notifications, with the released packages
docs/               language spec, error codes and recipes
evals/              tasks that test how well coding agents work with Ananke
```

The [agent evaluations](evals/README.md) describe how Ananke tests coding tasks.

## License

[MIT](LICENSE)
