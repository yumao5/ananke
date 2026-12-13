# Use the current time

With `uses clock` there is `clock.now()`, which a test can set. Do not use `new Date()` or `Date.now()` in a handler. A `Timestamp` is an ISO string.

```yaml
# ananke.modules.yaml
modules:
  notes:
    owns: [Note, Reminder]
```

```ananke
// ananke/contracts/reminders.ananke
entity Reminder tenant_scoped {
  note: Id<Note> @index
  due_at: Timestamp @index
}
```

```ananke
// ananke/notes/reminders.ananke
endpoint list_due_reminders GET /reminders/due
  policy is_member
  output List<Reminder>
  uses db, clock
```

```ts
// src/handlers/notes/list_due_reminders.ts
import { ok } from "@anankejs/runtime";
import type { ListDueRemindersHandler } from "../../../generated/context.ts";

const handler: ListDueRemindersHandler = async (_input, { db, clock }) =>
  ok(
    await db.reminders.select({
      where: { due_at: { lte: clock.now().toISOString() } },
      orderBy: { due_at: "asc" },
      limit: 100,
    }),
  );

export default handler;
```

```ts
// src/handlers/notes/list_due_reminders.test.ts
import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("list_due_reminders returns a reminder once its time has come", async () => {
  const app = await createTestApp();
  const { id, users, rows } = await app.createTenant();
  const due_at = "2030-01-01T09:00:00.000Z";
  await app.inTenant(id, async (db) => {
    await db.reminders.delete({ id: rows.Reminder.id });
    await db.reminders.insert({ note: rows.Note.id, due_at });
  });
  const listAt = async (time: string) => {
    app.services.clock.now = () => new Date(time);
    return (await app.call("list_due_reminders", users.Member)).body;
  };
  expect(await listAt("2030-01-01T08:59:59.000Z")).toEqual([]);
  expect(await listAt("2030-01-01T09:00:00.000Z")).toMatchObject([{ due_at }]);
});
```
