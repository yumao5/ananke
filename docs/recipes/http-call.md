# Call another service over HTTP

Handlers may not use the global `fetch`. With `uses http` there is `http.fetch`, which a test can replace. Do not trust the answer: check it with zod. A call cannot be undone, so one that changes something belongs at the end of the handler.

```ananke
// ananke/notes/quotes.ananke
endpoint add_quote POST /notes/quote
  policy is_member
  output Note
  errors Unavailable
  uses db, http
```

```ts
// src/handlers/notes/add_quote.ts
import { err, ok } from "@anankejs/runtime";
import { z } from "zod";
import type { AddQuoteHandler } from "../../../generated/context.ts";

const Quote = z.object({ text: z.string() });

const handler: AddQuoteHandler = async (_input, { db, http }) => {
  const response = await http.fetch("https://quotes.example.com/random");
  if (!response.ok) return err("Unavailable");
  const quote = Quote.safeParse(await response.json());
  return quote.success ? ok(await db.notes.insert({ text: quote.data.text })) : err("Unavailable");
};

export default handler;
```

```ts
// src/handlers/notes/add_quote.test.ts
import { expect, test } from "vitest";
import { createTestApp } from "../../../generated/testing.ts";

test("add_quote saves the quote, or says that there is none", async () => {
  const app = await createTestApp();
  const { users } = await app.createTenant();
  const answer = (response: Response) => {
    app.services.http.fetch = async () => response;
    return app.call("add_quote", users.Member);
  };
  expect(await answer(Response.json({ text: "Less is more" }))).toMatchObject({
    status: 200,
    body: { text: "Less is more" },
  });
  const unavailable = { status: 409, body: { error: "Unavailable" } };
  expect(await answer(new Response("", { status: 503 }))).toMatchObject(unavailable);
  expect(await answer(Response.json({ other: 1 }))).toMatchObject(unavailable);
});
```
