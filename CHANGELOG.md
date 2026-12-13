# Changelog

`@anankejs/compiler` and `@anankejs/runtime` always have the same version, and belong together. Before 1.0, any version can change the language, the generated code and the runtime; what to do about it is listed here.

## 0.1.0-alpha.0 (not published yet)

The first version, to try Ananke out. Not for production: see "What Ananke cannot know" and the reliability limits in `docs/spec.md`.

- The language: `roles`, `entity`, `event`, `policy`, `endpoint` and `listener`, with 28 error codes
- `anankec init`, `check`, `build`, `add`, `describe`, `explain`, `docs` and `contract accept`
- Generated: types, zod schemas, the Drizzle schema, routes, policies, a typed client, OpenAPI and security tests
- The runtime: a database filtered by tenant, transactions, events within the process, and sign-in for development
- The manual for coding agents, and ten recipes
