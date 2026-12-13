# A list in pages

Take `limit` and `offset` as optional inputs, and limit them. Sort by `id` last: without it, rows with the same value could be on two pages or on none.

```ananke
// ananke/notes/pages.ananke
endpoint browse_notes GET /notes/browse
  policy is_member
  input { limit: Option<Int>, offset: Option<Int> }
  output List<Note>
  uses db
```

```ts
// src/lib/page.ts
/** The part of a list that a caller asked for: at most 100 rows, by default 50. */
export function page({ limit, offset }: { limit: number | null; offset: number | null }) {
  return { limit: Math.min(Math.max(limit ?? 50, 1), 100), offset: Math.max(offset ?? 0, 0) };
}
```

```ts
// src/handlers/notes/browse_notes.ts
import { ok } from "@anankejs/runtime";
import type { BrowseNotesHandler } from "../../../generated/context.ts";
import { page } from "../../lib/page.ts";

const handler: BrowseNotesHandler = async (input, { db }) =>
  ok(await db.notes.select({ orderBy: { text: "asc", id: "asc" }, ...page(input) }));

export default handler;
```

```ts
// src/handlers/notes/browse_notes.test.ts
import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("browse_notes returns every note on exactly one page", async () => {
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  for (const text of ["b", "a", "a"]) await app.call("add_note", users.Member, { text });
  const browse = async (offset: number) =>
    (await app.call("browse_notes", users.Member, { limit: 2, offset })).body;
  const [first, second] = [await browse(0), await browse(2)];
  expect(first).toMatchObject([{ text: "a" }, { text: "a" }]);
  expect(second).toMatchObject([{ text: "b" }, { text: rows.Note.text }]);
  expect(await browse(4)).toEqual([]);
});
```
