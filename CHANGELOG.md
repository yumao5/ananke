# Changelog

`@anankejs/compiler` and `@anankejs/runtime` always have the same version, and belong together. Before 1.0, any version can change the language, the generated code and the runtime; what to do about it is listed here.

## 0.1.0-alpha.1 (not released yet)

To update, set both packages to this version, and run `pnpm install`, `pnpm exec anankec build` and `pnpm verify`. The language and the generated code are the same.

- Fixed: a list of more than 65,535 values in `where` failed with a 500. A list is now one parameter of the statement
- Fixed: the suggestion for `@unique(a, b)` led to a field that is unique on its own. It now says how to make a combination unique
- Fixed: the suggestion for a reference with a reserved name, such as `user: Id<User>`, is now `user_id` instead of `user_value`, like in a path
- New example: a [help desk](examples/helpdesk), with a [report](examples/helpdesk/GAPS.md) of what it had to work around

## 0.1.0-alpha.0 (2026-12-13)

The first version, to try Ananke out. Not for production: see "What Ananke cannot know" and the reliability limits in `docs/spec.md`.

- The language: `roles`, `entity`, `event`, `policy`, `endpoint` and `listener`, with 28 error codes
- `anankec init`, `check`, `build`, `add`, `describe`, `explain`, `docs` and `contract accept`
- Generated: types, zod schemas, the Drizzle schema, routes, policies, a typed client, OpenAPI and security tests
- The runtime: a database filtered by tenant, transactions, events within the process, and sign-in for development
- The manual for coding agents, and ten recipes
