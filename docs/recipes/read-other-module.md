# Read an entity of another module

A module lists the entity in `consumes`. Then `ctx.db` has it with only `get` and `select`. To change it, add an endpoint to the module that owns it, or emit an event that this module listens to.

```yaml
# ananke.modules.yaml
modules:
  notes:
    owns: [Note]
  stats:
    consumes: [Note]
```

```ananke
// ananke/stats/stats.ananke
policy can_see_stats = user.role == Owner

endpoint count_notes GET /stats/notes
  policy can_see_stats
  output Int
  uses db
```

```ts
// src/handlers/stats/count_notes.ts
import { ok } from "@anankejs/runtime";
import type { CountNotesHandler } from "../../../generated/context.ts";

const handler: CountNotesHandler = async (_input, { db }) => ok((await db.notes.select()).length);

export default handler;
```

```ts
// src/handlers/stats/count_notes.test.ts
import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("count_notes counts the notes of the own tenant", async () => {
  const app = await createTestApp();
  const { users } = await app.createTenant();
  await app.createTenant();
  await app.call("add_note", users.Owner, { text: "Second" });
  expect(await app.call("count_notes", users.Owner)).toEqual({ status: 200, body: 2 });
});
```
