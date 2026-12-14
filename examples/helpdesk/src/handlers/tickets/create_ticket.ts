import { AnankeError, err, ok } from "@anankejs/runtime";
import type { CreateTicketContext, CreateTicketHandler } from "../../../generated/context.ts";
import { cleanText, MAX_TEXT, MAX_TITLE } from "../../lib/text.ts";
import { words } from "../../lib/words.ts";
import { memberProjects, recordChange } from "./shared.ts";

/** Counts up for each project. Waits for other requests that create a ticket in the same one. */
async function nextNumber(db: CreateTicketContext["db"], project: string): Promise<number> {
  const count = async (): Promise<number | null> => {
    // Changes nothing, but locks the row, so that `last` is still right in the next step.
    const [counter] = await db.ticketCounters.update({ project }, { project });
    if (counter === undefined) return null;
    const last = counter.last + 1;
    await db.ticketCounters.update({ project }, { last });
    return last;
  };
  const number = await count();
  if (number !== null) return number;
  try {
    await db.transaction((tx) => tx.ticketCounters.insert({ project, last: 1 }));
    return 1;
  } catch (error) {
    // Another request created the first ticket at the same time.
    const isTaken = error instanceof AnankeError && error.code === "Conflict";
    const next = isTaken ? await count() : null;
    if (next === null) throw error;
    return next;
  }
}

const handler: CreateTicketHandler = async (input, { db, user, clock }) => {
  const title = cleanText(input.title, MAX_TITLE);
  const description = input.description.trim();
  if (title === null || description.length > MAX_TEXT) return err("InvalidText");

  const project = await db.projects.get(input.project);
  if (project === null) return err("NotFound");
  if (user.role === "Agent" && !(await memberProjects(db, user)).includes(project.id)) {
    return err("NotFound");
  }

  const ticket = await db.tickets.insert({
    project: project.id,
    reference: `${project.key}-${await nextNumber(db, project.id)}`,
    title,
    description,
    priority: input.priority ?? "Normal",
    requester: user.userId,
    last_activity_at: clock.now().toISOString(),
  });
  for (const word of words(`${title} ${description}`)) {
    await db.ticketWords.insert({ ticket: ticket.id, word });
  }
  await recordChange(db, user, ticket.id, "Created");
  return ok(ticket);
};

export default handler;
