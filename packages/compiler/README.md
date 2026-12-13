# @anankejs/compiler

`anankec`, the compiler of Ananke: a small declaration language for multi-tenant SaaS backends. You declare entities, policies and endpoints in `.ananke` files and write the business logic in TypeScript. The compiler generates the backend around it (Hono, Drizzle, zod), and rejects missing tenant isolation and missing authorization checks.

**This is an alpha version, not for production.** Any version can change the language and the generated code.

Needs Node.js 22.18 or later, and pnpm.

```sh
pnpm dlx @anankejs/compiler@alpha init my-notes
cd my-notes
pnpm install
pnpm verify
pnpm dev
```

The new project has a small notes API with tests. In it, `pnpm exec anankec docs --agent` prints the manual, and `pnpm exec anankec docs` lists the recipes. The generated code uses `@anankejs/runtime`, always in the same version.

[Documentation and source](https://github.com/yumao5/ananke)

License: MIT
