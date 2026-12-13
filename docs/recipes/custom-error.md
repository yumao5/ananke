# An error of your own

List the name in `errors` and return it with `err`. The caller gets status 409 with `{ "error": "NoteTooLong" }`, and the generated client knows the name. Only `NotFound` has its own status, 404. Everything that the handler wrote is undone.

```ananke
// ananke/notes/append.ananke
endpoint append_note POST /notes/:id/append
  policy is_member
  input { id: Id<Note>, text: Text }
  output Note
  errors NotFound | NoteTooLong
  uses db
```

```ts
// src/handlers/notes/append_note.ts
import { err, ok } from "@anankejs/runtime";
import type { AppendNoteHandler } from "../../../generated/context.ts";

const MAX_LENGTH = 1000;

const handler: AppendNoteHandler = async ({ id, text }, { db }) => {
  const note = await db.notes.get(id);
  if (note === null) return err("NotFound");
  const combined = `${note.text}\n${text}`;
  if (combined.length > MAX_LENGTH) return err("NoteTooLong");
  const [updated] = await db.notes.update({ id }, { text: combined });
  return updated === undefined ? err("NotFound") : ok(updated);
};

export default handler;
```

```ts
// src/handlers/notes/append_note.test.ts
import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("append_note adds a line, up to a limit", async () => {
  const app = await createTestApp();
  const { id: tenant, users, rows } = await app.createTenant();
  const { id, text } = rows.Note;
  const append = (more: string) => app.call("append_note", users.Member, { id, text: more });
  expect(await append("more")).toMatchObject({ status: 200, body: { text: `${text}\nmore` } });
  expect(await append("x".repeat(1000))).toMatchObject({
    status: 409,
    body: { error: "NoteTooLong" },
  });
  const saved = await app.inTenant(tenant, (db) => db.notes.get(id));
  expect(saved?.text).toBe(`${text}\nmore`);
});
```
