# An endpoint without signing in

A `public` endpoint has no user and no tenant, so it only reaches `global` entities. Their rows are the same for all tenants. Never make an entity `global` only to use it here: its rows would be visible to everyone.

```yaml
# ananke.modules.yaml
modules:
  notes:
    owns: [Note]
  plans:
    owns: [Plan]
```

```ananke
// ananke/contracts/plans.ananke
entity Plan global {
  code: String @unique
  monthly_price: Money
}
```

```ananke
// ananke/plans/plans.ananke
endpoint list_plans GET /plans
  public
  output List<Plan>
  uses db
```

```ts
// src/handlers/plans/list_plans.ts
import { ok } from "@anankejs/runtime";
import type { ListPlansHandler } from "../../../generated/context.ts";

const handler: ListPlansHandler = async (_input, { db }) =>
  ok(await db.plans.select({ orderBy: { code: "asc" } }));

export default handler;
```

```ts
// src/handlers/plans/list_plans.test.ts
import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("list_plans works without signing in", async () => {
  const app = await createTestApp();
  const { rows } = await app.createTenant();
  expect(await app.call("list_plans", null)).toEqual({ status: 200, body: [rows.Plan] });
});
```
