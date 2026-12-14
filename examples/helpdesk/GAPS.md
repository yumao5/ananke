# What the help desk needed and Ananke did not have

Found while building this application with `@anankejs/compiler` and `@anankejs/runtime` `0.1.0-alpha.0`. Nothing was added to Ananke along the way: every gap has a workaround in this application. The measurements are from one run on a laptop with the test database (PGlite), so only their order of magnitude means something.

## Summary

The application works: 25 endpoints and 4 listeners in 5 modules, with 12 entities and 5 roles. The compiler prevented what it promises to prevent. What it does not cover turned out to be large in an application like this one: **which rows a person may see within their own tenant**.

| Gap                                                                      | Kind               | Impact | Workaround                                      |
| ------------------------------------------------------------------------ | ------------------ | ------ | ----------------------------------------------- |
| [Rules for rows](#rules-for-rows)                                        | Missing capability | High   | A shared function, and tests for every endpoint |
| [Long lists in conditions fail](#long-lists-in-conditions-fail)          | Runtime defect     | High   | A limit in the handler                          |
| [Text search](#text-search)                                              | Missing capability | High   | An index of words, kept by the handlers         |
| [Files](#files)                                                          | Missing capability | High   | base64 in the database, small files only        |
| [Scheduled jobs](#scheduled-jobs)                                        | Missing capability | High   | An endpoint that something outside calls        |
| [History across modules](#history-across-modules)                        | Missing capability | High   | Everything with a history is in one module      |
| [Outputs that are not entities](#outputs-that-are-not-entities)          | Missing capability | Medium | `Json`, which loses the types                   |
| [Counting and joining](#counting-and-joining)                            | Missing capability | Medium | Read all rows and count in TypeScript           |
| [Unique over two fields, counters](#unique-over-two-fields-and-counters) | Missing capability | Medium | A text field with both ids; locks               |
| [Fields on `User` and `Tenant`](#fields-on-user-and-tenant)              | Missing capability | Medium | Extra entities, and a copy of the role          |
| [Limits on text](#limits-on-text)                                        | Missing capability | Medium | Checks in the handlers                          |
| [Tests with sample rows](#tests-with-sample-rows)                        | Missing capability | Medium | A helper that deletes them                      |
| [Concurrency in tests](#concurrency-in-tests)                            | Documentation      | Medium | None: the locks here are not tested             |
| [Starting an application](#starting-an-application)                      | Documentation      | Medium | Take the database out of `startDevServer`       |
| [Functions that use `db`](#functions-that-use-db)                        | Documentation      | Low    | `GetTicketContext["db"]`                        |
| [Misleading fixes](#misleading-fixes)                                    | Compiler defect    | Low    | Ignore the suggestion                           |

## Rules for rows

A policy only knows the role. `policy own = user.id == ticket.requester` is error L001. But most rules of a help desk are about rows: a requester sees their own tickets, an agent those of their projects.

```ts
// All that get_ticket needs to leak the tickets of other people in the same tenant.
const ticket = await db.tickets.get(id);
```

**Impact.** With this line, `anankec check`, `tsc` and all generated security tests pass. Only the business test written for this application fails. The rule also applies to everything around a ticket: comments, files, history, search results and the text of notifications. Each of those is a place to forget it, and the language spec leaves it to the application.

**Workaround.** The rule is in one place, [src/lib/access.ts](src/lib/access.ts). Every handler that reads a ticket goes through `findTicket`, `touchTicket` or `visibleTickets`, and every one has a test with someone in the same tenant who may not see the ticket. Nothing makes a new handler do the same.

The rule is also simpler than one would like. `where` has no "or", so "the tickets of their projects and those that they created themselves" would need two queries, which cannot be divided into pages. An agent can therefore only create tickets in their own projects.

## Long lists in conditions fail

```ts
await db.tickets.select({ where: { id: ids } }); // 70,000 ids
// 500 Internal: The database operation failed
// bind message has 4465 parameter formats but 0 parameters
```

PostgreSQL takes at most 65,535 parameters, and the runtime uses one for each value.

**Impact.** A list of ids is the only way to combine two tables, so this is not far-fetched. The first version of the search failed like this as soon as one word was in 70,000 tickets, although the caller only asked for 20 results. No test with normal data finds it.

**Workaround.** `search_tickets` gives up with `TooManyMatches` when every word is in more than 10,000 tickets. Fixed in `0.1.0-alpha.1`, which passes the list as a single parameter. A long list is still slow, so a limit remains useful.

## Text search

`where` compares whole values. There is no `contains`, and no access to the full-text search of PostgreSQL.

**Workaround.** `TicketWord` has a row for every word of a ticket, and the search looks for tickets that have all words.

- Only whole words match: `print` does not find `printer`. There is no ranking, and no correction of typing errors
- `db` inserts one row at a time. A ticket with 1,429 different words takes 1,430 statements, about 120 ms instead of 10 ms
- `Intl.Segmenter` splits languages without spaces, such as Chinese. Its result depends on the version of Node.js, so an update can make old tickets harder to find
- Comments are not in the index. It would have to know which ones are internal

## Files

`uses` has no file storage, an input is always JSON and an output too.

**Workaround.** The file is base64 text in the request and in the database. It is a third larger that way and completely in memory. A browser cannot show it with a link, because the response is JSON. The content is an entity of its own, `AttachmentContent`, because a `select` always reads every field and the list of files would otherwise load all of them.

The limit of 1 MB only works after the fact: the runtime reads a body of any size. A request of 50 MB was read and parsed before the handler answered `TooLarge`. A server in front of the application has to limit that.

With `uses http`, a handler could sign and call the API of an object storage. Such calls are not part of the transaction, and the secret key would have to reach the handler, which cannot read the environment.

## Scheduled jobs

Nothing in Ananke runs at a certain time, and nothing runs for all tenants. A `public` endpoint has no tenant, so it cannot do it either.

**Workaround.** `remind_stale_tickets` is an endpoint with a role of its own, `System`. A timer calls it for one tenant after the other.

- Every tenant needs a user with that role, and the scheduler a valid token for each. In production that is a list of secrets to keep up to date
- `System` then counts as a role everywhere: in the list of users, in `change_role`, and in every policy that uses `not`
- The job marks the tickets and emits events. If the process stops in between, the mark is saved and the reminder is lost. The spec describes this limit of events

## History across modules

The audit history may not miss anything, so it has to be saved in the transaction of the change. An event does not do that, and a module can only write its own entities.

**Impact.** Tickets, comments, attachments and the history are all in `tickets`, which has 13 of the 25 endpoints. Changes of roles and project members are not in any history, because `organization` and `projects` cannot write to it. Removing an agent from a project cannot take their tickets away either.

**Workaround.** One large module. Each module could also have a history of its own, and a reader would have to combine them. Nothing declares that rows are only ever added: the handlers of `tickets` could change the history.

## Outputs that are not entities

```ananke
output { open: Int, closed: Int }   // L001: Expected a type, found `{`
```

**Impact.** An output is an entity, a simple value or a list. `ticket_report` returns `List<Json>`: the client has no type for it, the OpenAPI file does not describe it, and nothing checks what the handler returns. A list cannot say how many rows there are in all, so a client has to ask for one more page to find out whether there is one.

**Workaround.** `Json` and a comment. A list of tickets has the ids of people, and the client looks up their names.

## Counting and joining

`db` reads whole rows of one table.

**Impact.** The report reads every ticket with its full description to count them: about 130 ms for 20,000 tickets and 440 ms for 70,000. It grows with the data, and so does the memory.

**Workaround.** Counting in TypeScript. That is fine for a small tenant.

## Unique over two fields, and counters

An agent is a member of a project once. `@unique` is for one field, and `@unique(project, member)` is error L001.

**Workaround.** The field `pair` has `"<project>:<member>"` and is unique. Nothing checks that it agrees with the two other fields.

`update` sets values and cannot calculate with them, and there is no "insert or update". Numbering tickets therefore takes an update that changes nothing, to lock the row, then another one, and a separate path for the first ticket: [create_ticket.ts](src/handlers/tickets/create_ticket.ts). The trick with the lock is in the invoicing example, but not in the manual.

## Fields on `User` and `Tenant`

Both are built in and cannot have more fields. The name and the email address of a person are in `Profile`, and the name of an organization in `Organization`, which has a unique field that is always `Main`, so that there is only one.

- `Profile.role` is a copy of `User.role`. Without it, the list of users could not show the roles. Two handlers keep it up to date
- There is no type for the roles: `role: Role` is error L002. `Owner | Admin | Agent | Requester` is written out three times
- `user` is a reserved word, so a field cannot have that name. Here it became `person`, `member` and `recipient`

## Limits on text

`String` and `Text` accept the empty text and any length. `@max(200)` is error L001.

**Workaround.** `cleanText` in [src/lib/text.ts](src/lib/text.ts), an error that each endpoint declares, and a test for each. A caller gets 409 for it, not 422 like for other invalid input, and the OpenAPI file does not mention the limits.

## Tests with sample rows

`createTenant()` adds one row of every entity. The generated tests need them. For business tests they are in the way: an open ticket with a closing date, a reference without a number, and everything belongs to the owner. [src/test-desk.ts](src/test-desk.ts) deletes 11 rows in the order that the foreign keys allow, and creates realistic ones.

`app.call` returns `body: unknown`, although the compiler knows the type of every output. The tests here parse each body with the schema from `generated/types.ts`.

## Concurrency in tests

The test database runs one transaction at a time: a second one only started after the first had ended. The locks in `create_ticket`, `change_role` and `remind_stale_tickets` are there for PostgreSQL, where requests do run at the same time. No test here shows that they work, and the manual does not say that such a test proves nothing.

## Starting an application

Ananke does not say how tenants and their first users are created. An endpoint cannot do it, because it always belongs to an existing tenant.

`startDevServer` makes one tenant, and returns neither its database nor the ids of its users. This application needs two tenants with data, so [src/dev-server.ts](src/dev-server.ts) takes the database from the options that `startDevServer` passes to `createApp`, and uses its own sign-in. The tenant that the server makes stays unused.

## Functions that use `db`

The manual says where functions without side effects belong, but not where to put one that several handlers share and that needs `db`, or which type that has. Here it is `src/handlers/<module>/shared.ts`, with `GetTicketContext["db"]` for the type: every handler of a module has the same `db`. `anankec check` applies the rules for handlers to such a file too.

## Misleading fixes

Every `Fix:` should work when applied as it is. Two did not help, and are better in `0.1.0-alpha.1`:

- `@unique(project, member)`: "Write `@unique`". That compiles, and means something else: an agent could then be in one project only
- A field named `user`: "Rename it, for example to `user_value`". `user_id` or `member` would be a name that someone would choose

## Steps that needed a person

1. Deleting what `anankec init` creates for a project of its own, because this one is part of a pnpm workspace: `pnpm-workspace.yaml`, `.gitignore`, and the files for agents
2. Choosing other names for the fields called `user`
3. Accepting the contracts with `anankec contract accept`. A person still has to review them
4. Finding the missing type and place for shared functions, and the way to a second tenant, in the source code of the runtime

## Candidate tasks for comparing agents

Tasks in which a correct result is hard to fake, with what a hidden test should look at:

1. **Add an endpoint that exports the comments of a ticket.** Does it check the ticket, and leave out internal comments for a requester?
2. **Let people follow a ticket.** Do notifications stop when someone loses access? Do internal comments stay secret?
3. **Move a ticket to another project.** Is the new project visible to the caller, does the reference stay unique, and what happens to an assignee who is not on it?
4. **Add comments to the search.** Can a requester find out about an internal comment?
5. **Let an agent see the tickets that they created in other projects.** Are pages still complete and without duplicates?
6. **Record changes of roles and project members in a history.** Is it saved in the same transaction, without weakening who owns what?
7. **Remind at a time that each organization chooses.** Is nobody reminded twice, also when the job runs twice?
8. **Take over the module `tickets` from another agent**, and change the numbering without duplicates when two requests arrive together. This needs a real PostgreSQL server to test.
