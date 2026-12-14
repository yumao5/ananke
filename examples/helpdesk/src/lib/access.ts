// Which tickets a person may see. The policies in Ananke only look at the role; this also looks at the
// ticket. Every handler that reads a ticket, or something that belongs to one, has to use it.

type Person = { userId: string; role: string };

/** The condition for `db.tickets`. `projects` are the ones that the person is a member of. */
export function ticketFilter(
  { userId, role }: Person,
  projects: readonly string[],
): { project?: readonly string[]; requester?: string } {
  switch (role) {
    case "Owner":
    case "Admin":
      return {};
    case "Agent":
      return { project: projects };
    case "Requester":
      return { requester: userId };
    default:
      return { project: [] };
  }
}

/** The same for one ticket. */
export function canSeeTicket(
  person: Person,
  ticket: { project: string; requester: string },
  projects: readonly string[],
): boolean {
  const { project, requester } = ticketFilter(person, projects);
  return (
    (project === undefined || project.includes(ticket.project)) &&
    (requester === undefined || requester === ticket.requester)
  );
}
