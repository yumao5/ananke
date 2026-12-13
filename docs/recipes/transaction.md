# Use a transaction

Every request already is one transaction: `err(...)` and exceptions undo all its writes. `db.transaction` is for a part that may fail while the request goes on. Here a name that exists already is skipped. The `catch` must be outside the transaction, because PostgreSQL refuses everything after a failed statement.

```yaml
# ananke.modules.yaml
modules:
  notes:
    owns: [Note, Label]
```

```ananke
// ananke/contracts/labels.ananke
entity Label tenant_scoped {
  name: String @unique
}
```

```ananke
// ananke/notes/labels.ananke
endpoint add_labels POST /labels
  policy is_member
  input { names: List<String> }
  output List<Label>
  errors Empty
  uses db
```

```ts
// src/handlers/notes/add_labels.ts
import { err, AnankeError, ok } from "@anankejs/runtime";
import type { AddLabelsHandler } from "../../../generated/context.ts";

const handler: AddLabelsHandler = async ({ names }, { db }) => {
  const added = [];
  for (const name of names) {
    try {
      added.push(await db.transaction((tx) => tx.labels.insert({ name })));
    } catch (error) {
      if (!(error instanceof AnankeError && error.code === "Conflict")) throw error;
    }
  }
  return added.length === 0 ? err("Empty") : ok(added);
};

export default handler;
```

```ts
// src/handlers/notes/add_labels.test.ts
import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("add_labels skips the names that exist", async () => {
  const app = await createTestApp();
  const { id, users } = await app.createTenant();
  const add = (names: string[]) => app.call("add_labels", users.Member, { names });
  expect(await add(["red", "blue", "red"])).toMatchObject({
    status: 200,
    body: [{ name: "red" }, { name: "blue" }],
  });
  expect(await add(["blue"])).toMatchObject({ status: 409, body: { error: "Empty" } });
  const where = { name: ["red", "blue"] };
  expect(await app.inTenant(id, (db) => db.labels.select({ where }))).toHaveLength(2);
});
```
