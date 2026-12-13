# Emit an event and listen to it

A listener runs after the request is saved, in the same tenant. The event only has ids: the listener reads the rows again, because they may have changed. Listeners can be lost in a crash, so they are for work that may be missing once.

```yaml
# ananke.modules.yaml
modules:
  notes:
    owns: [Note]
    publishes: [NoteShared]
  mail:
    consumes: [Note]
    subscribes: [NoteShared]
```

```ananke
// ananke/contracts/events.ananke
event NoteShared { note: Id<Note>, with: Email }
```

```ananke
// ananke/notes/share.ananke
endpoint share_note POST /notes/:id/share
  policy is_member
  input { id: Id<Note>, with: Email }
  output Note
  errors NotFound
  uses db
  emits NoteShared
```

```ananke
// ananke/mail/mail.ananke
listener mail_note on NoteShared
  uses db, email
```

```ts
// src/handlers/notes/share_note.ts
import { err, ok } from "@anankejs/runtime";
import type { ShareNoteHandler } from "../../../generated/context.ts";

const handler: ShareNoteHandler = async (input, { db, emit }) => {
  const note = await db.notes.get(input.id);
  if (note === null) return err("NotFound");
  emit("NoteShared", { note: note.id, with: input.with });
  return ok(note);
};

export default handler;
```

```ts
// src/handlers/mail/mail_note.ts
import type { MailNoteHandler } from "../../../generated/context.ts";

const handler: MailNoteHandler = async ({ payload }, { db, email }) => {
  const note = await db.notes.get(payload.note);
  if (note === null) return;
  await email.send({ to: payload.with, subject: "A note for you", text: note.text });
};

export default handler;
```

```ts
// src/handlers/notes/share_note.test.ts
import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("share_note sends the note, but not one that does not exist", async () => {
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  const share = (id: string) =>
    app.call("share_note", users.Member, { id, with: "ann@example.com" });
  expect((await share(crypto.randomUUID())).status).toBe(404);
  expect(app.services.emails).toEqual([]);
  expect((await share(rows.Note.id)).status).toBe(200);
  expect(app.services.emails).toMatchObject([{ to: "ann@example.com", text: rows.Note.text }]);
});
```

```ts
// src/handlers/mail/mail_note.test.ts
import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("mail_note does nothing when the note is gone", async () => {
  const app = await createTestApp();
  const { users } = await app.createTenant();
  const payload = { note: crypto.randomUUID(), with: "ann@example.com" };
  await app.emit("NoteShared", users.Member, payload);
  expect(app.logged).toEqual([]);
  expect(app.services.emails).toEqual([]);
});
```
