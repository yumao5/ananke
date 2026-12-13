import { pgTable, text } from "drizzle-orm/pg-core";
import { expect, test } from "vitest";
import { closeTestDatabases, createTestDatabase } from "../src/testing.ts";

const notes = pgTable("notes", { id: text("id").primaryKey() });
const labels = pgTable("labels", { id: text("id").primaryKey() });

test("every test database starts empty and has its own rows", async () => {
  const schema = { notes };
  const first = await createTestDatabase(schema);
  await first.insert(notes).values({ id: "a" });
  // The second and later ones are copies of the first, from before it had rows.
  const second = await createTestDatabase(schema);
  expect(await second.select().from(notes)).toEqual([]);
  await second.insert(notes).values({ id: "b" });
  const third = await createTestDatabase(schema);
  expect(await third.select().from(notes)).toEqual([]);
  expect(await first.select().from(notes)).toEqual([{ id: "a" }]);
  // The primary key is in the copy too.
  await expect(second.insert(notes).values({ id: "b" })).rejects.toThrow();
});

test("another schema gets other tables", async () => {
  await createTestDatabase({ notes });
  const database = await createTestDatabase({ labels });
  expect(await database.select().from(labels)).toEqual([]);
  await expect(database.select().from(notes)).rejects.toThrow();
});

test("closing ends the databases of before, and not the ones after", async () => {
  const schema = { notes };
  const before = await createTestDatabase(schema);
  await closeTestDatabases();
  await expect(before.select().from(notes)).rejects.toThrow();
  const after = await createTestDatabase(schema);
  expect(await after.select().from(notes)).toEqual([]);
  await closeTestDatabases();
});
