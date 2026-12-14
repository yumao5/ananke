# Help desk

A larger example of an Ananke application: a help desk for many organizations. It was built to find out where the language and the runtime fall short; [GAPS.md](GAPS.md) has the result.

It uses the released packages from npm (`0.1.0-alpha.0`), not the ones of this repository.

## Try it

You need Node.js 22.18+ and pnpm. In a checkout of the repository:

```sh
pnpm install
cd examples/helpdesk
pnpm verify   # checks the declarations, the types and the tests
pnpm dev      # runs the API at http://127.0.0.1:3000
```

`pnpm dev` starts with two organizations, Acme and Globex, and prints a token for each person. Create a ticket as `Acme Requester`:

```sh
TOKEN=...   # from the output of pnpm dev
API=http://127.0.0.1:3000
curl -H "authorization: Bearer $TOKEN" $API/projects
curl -H "authorization: Bearer $TOKEN" -H "content-type: application/json" \
  -d '{"project":"<id of the project>","title":"Printer on fire","description":"Send help"}' $API/tickets
curl -H "authorization: Bearer $TOKEN" "$API/tickets/search?query=printer"
```

`Acme Agent` finds the ticket too, and `Globex Owner` does not. [src/workflow.test.ts](src/workflow.test.ts) goes through the whole life of a ticket with the generated client.

## Who can do what

| Role        | Tickets                                    | Besides                               |
| ----------- | ------------------------------------------ | ------------------------------------- |
| `Owner`     | all                                        | organization, roles, users, projects  |
| `Admin`     | all                                        | agents, requesters, projects, reports |
| `Agent`     | those of the projects they are a member of | internal comments, history            |
| `Requester` | their own                                  |                                       |
| `System`    | none                                       | runs the jobs                         |

A policy in Ananke decides which roles may call an endpoint. Which tickets someone sees is in [src/lib/access.ts](src/lib/access.ts).

## Modules

| Module          | Has                                                                              |
| --------------- | -------------------------------------------------------------------------------- |
| `organization`  | the name of the organization, users with their profiles and roles                |
| `projects`      | projects and the agents who work on them                                         |
| `tickets`       | tickets, comments, attachments, the search index, the audit history, and one job |
| `notifications` | notifications in the application and by email, from the events of `tickets`      |
| `reports`       | the number of tickets in each project, read from `tickets` and `projects`        |

## What stands in for a real service

| Service       | Here                                                         | In production                                                     |
| ------------- | ------------------------------------------------------------ | ----------------------------------------------------------------- |
| Database      | PGlite, in memory                                            | PostgreSQL                                                        |
| Sign-in       | tokens from `createDevAuth`, printed when the server starts  | an `AuthAdapter` for an identity provider                         |
| Email         | printed in the terminal                                      | an `EmailSender` for a mail service                               |
| File storage  | base64 text in the database, at most 1 MB for a file         | object storage, see [GAPS.md](GAPS.md#files)                      |
| Scheduled job | a timer in the server, [scheduler.ts](src/jobs/scheduler.ts) | a scheduler that calls `POST /jobs/stale-tickets` for each tenant |
