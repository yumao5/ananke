# Create, read, update and delete

`anankec init` has an endpoint that creates notes and one that lists them. These three complete it. `update` and `delete` return the rows that they changed, so an empty list means that there is no such row.

```ananke
// ananke/notes/edit.ananke
endpoint get_note GET /notes/:id
  policy is_member
  input { id: Id<Note> }
  output Note
  errors NotFound
  uses db

endpoint update_note PATCH /notes/:id
  policy is_member
  input { id: Id<Note>, text: Text }
  output Note
  errors NotFound
  uses db

endpoint delete_note DELETE /notes/:id
  policy is_member
  input { id: Id<Note> }
  output Note
  errors NotFound
  uses db
```

```ts
// src/handlers/notes/get_note.ts
import { err, ok } from "@anankejs/runtime";
import type { GetNoteHandler } from "../../../generated/context.ts";

const handler: GetNoteHandler = async ({ id }, { db }) => {
  const note = await db.notes.get(id);
  return note === null ? err("NotFound") : ok(note);
};

export default handler;
```

```ts
// src/handlers/notes/update_note.ts
import { err, ok } from "@anankejs/runtime";
import type { UpdateNoteHandler } from "../../../generated/context.ts";

const handler: UpdateNoteHandler = async ({ id, text }, { db }) => {
  const [note] = await db.notes.update({ id }, { text });
  return note === undefined ? err("NotFound") : ok(note);
};

export default handler;
```

```ts
// src/handlers/notes/delete_note.ts
import { err, ok } from "@anankejs/runtime";
import type { DeleteNoteHandler } from "../../../generated/context.ts";

const handler: DeleteNoteHandler = async ({ id }, { db }) => {
  const [note] = await db.notes.delete({ id });
  return note === undefined ? err("NotFound") : ok(note);
};

export default handler;
```

```ts
// src/handlers/notes/get_note.test.ts
import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("get_note returns the note, or NotFound", async () => {
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  const found = await app.call("get_note", users.Member, { id: rows.Note.id });
  expect(found).toEqual({ status: 200, body: rows.Note });
  const missing = await app.call("get_note", users.Member, { id: crypto.randomUUID() });
  expect(missing).toMatchObject({ status: 404, body: { error: "NotFound" } });
});
```

```ts
// src/handlers/notes/update_note.test.ts
import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("update_note changes the text, or answers NotFound", async () => {
  const app = await createTestApp();
  const { id: tenant, users, rows } = await app.createTenant();
  const { id } = rows.Note;
  const updated = await app.call("update_note", users.Member, { id, text: "New" });
  expect(updated).toMatchObject({ status: 200, body: { id, text: "New" } });
  expect(await app.inTenant(tenant, (db) => db.notes.get(id))).toEqual(updated.body);
  const input = { id: crypto.randomUUID(), text: "New" };
  expect((await app.call("update_note", users.Member, input)).status).toBe(404);
});
```

```ts
// src/handlers/notes/delete_note.test.ts
import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("delete_note removes the note, and then there is none", async () => {
  const app = await createTestApp();
  const { id: tenant, users, rows } = await app.createTenant();
  const { id } = rows.Note;
  expect((await app.call("delete_note", users.Member, { id })).status).toBe(200);
  expect(await app.inTenant(tenant, (db) => db.notes.select())).toEqual([]);
  expect((await app.call("delete_note", users.Member, { id })).status).toBe(404);
});
```
