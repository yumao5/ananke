import { err, ok } from "@anankejs/runtime";
import type { SearchTicketsHandler } from "../../../generated/context.ts";
import { page } from "../../lib/page.ts";
import { words } from "../../lib/words.ts";
import { visibleTickets } from "./shared.ts";

/** A condition with more than 65,535 values fails in PostgreSQL, and a long one is slow. */
export const MAX_MATCHES = 10_000;

const handler: SearchTicketsHandler = async ({ query, ...rest }, { db, user }) => {
  const all = words(query);
  if (all.length === 0) return ok([]);

  // Start with a word that is not in too many tickets, and look for the others only in those.
  let ids: string[] | null = null;
  let first = "";
  for (first of all) {
    const rows = await db.ticketWords.select({ where: { word: first }, limit: MAX_MATCHES + 1 });
    if (rows.length > MAX_MATCHES) continue;
    ids = rows.map(({ ticket }) => ticket);
    break;
  }
  if (ids === null) return err("TooManyMatches");
  for (const word of all) {
    if (word === first || ids.length === 0) continue;
    const rows = await db.ticketWords.select({ where: { word, ticket: ids } });
    ids = [...new Set(rows.map(({ ticket }) => ticket))];
  }

  return ok(
    await db.tickets.select({
      where: { ...(await visibleTickets(db, user)), id: ids },
      orderBy: { last_activity_at: "desc", id: "asc" },
      ...page(rest),
    }),
  );
};

export default handler;
