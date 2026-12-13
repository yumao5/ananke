# Create a module

A module is a directory in `ananke/` with an entry in `ananke.modules.yaml`. These commands create the one below; the handler and the test are then yours to write.

```sh
anankec add module tasks
anankec add entity Task "title: String" "done: Bool @default(false)" --module tasks
anankec add endpoint finish_task POST /tasks/:id/finish --module tasks --policy is_member \
  --input "id: Id<Task>" --output Task --errors NotFound --uses db
```

The result:

```yaml
# ananke.modules.yaml
# Which module owns an entity and may change its rows. Other modules list it in `consumes`.
modules:
  notes:
    owns: [Note]
  tasks:
    owns: [Task]
```

```ananke
// ananke/contracts/contracts.ananke
// What the modules share. After a change, run `anankec contract accept`.
roles { Owner Member }

entity Note tenant_scoped {
  text: Text
}

entity Task tenant_scoped {
  title: String
  done: Bool @default(false)
}
```

```ananke
// ananke/tasks/tasks.ananke
endpoint finish_task POST /tasks/:id/finish
  policy is_member
  input { id: Id<Task> }
  output Task
  errors NotFound
  uses db
```

```ts
// src/handlers/tasks/finish_task.ts
import { err, ok } from "@anankejs/runtime";
import type { FinishTaskHandler } from "../../../generated/context.ts";

const handler: FinishTaskHandler = async ({ id }, { db }) => {
  const [task] = await db.tasks.update({ id }, { done: true });
  return task === undefined ? err("NotFound") : ok(task);
};

export default handler;
```

```ts
// src/handlers/tasks/finish_task.test.ts
import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("finish_task marks the task as done", async () => {
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  const result = await app.call("finish_task", users.Member, { id: rows.Task.id });
  expect(result).toMatchObject({ status: 200, body: { done: true } });
  const unknown = { id: crypto.randomUUID() };
  expect((await app.call("finish_task", users.Member, unknown)).status).toBe(404);
});
```
