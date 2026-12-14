// The application on this computer, with a database in memory and two tenants to try it with.
import { startDevServer } from "@anankejs/runtime/dev";
import { createDevAuth, createEventBus, runInScope } from "@anankejs/runtime/server";
import { createClient } from "../generated/client.ts";
import type { AppOptions } from "../generated/context.ts";
import type { Events } from "../generated/events.ts";
import type { Role } from "../generated/policies.ts";
import { createApp } from "../generated/routes.ts";
import * as schema from "../generated/schema.ts";

const PEOPLE = ["Owner", "Admin", "Agent", "Requester"] as const;
const ROLES = [...PEOPLE, "System"] as const;
type Person = (typeof PEOPLE)[number];

export type Api = ReturnType<typeof createClient>;
export type Helpdesk = Awaited<ReturnType<typeof startHelpdesk>>;

export async function startHelpdesk(
  options: { port: number } & Pick<AppOptions, "email" | "clock">,
) {
  const auth = createDevAuth({ secret: crypto.randomUUID(), roles: ROLES });
  const bus = createEventBus<Events>();
  const databases: AppOptions["database"][] = [];
  // startDevServer makes one tenant, and does not return its database. The tenants here need their
  // own database access and tokens, so this takes the database from what it gives to createApp.
  const server = await startDevServer<Role, Events>({
    schema,
    roles: ROLES,
    port: options.port,
    print: () => {},
    createApp: ({ database, logger }) => {
      databases.push(database);
      const { email, clock } = options;
      return createApp({ database, auth, bus, email, clock, ...(logger ? { logger } : {}) });
    },
  });
  const [database] = databases;
  if (database === undefined) throw new Error("startDevServer did not create the application");

  const clientFor = async (tenantId: string, userId: string, role: Role) => {
    const token = await auth.sign({ tenantId, userId, role }, { expiresIn: "30d" });
    return { token, api: createClient({ baseUrl: server.url, token: () => token }) };
  };

  /** Tenants are created outside the API: an endpoint always belongs to one that exists. */
  const createTenant = async (name: string, projectName: string, key: string) => {
    const [tenant] = await database.insert(schema.tenants).values({}).returning();
    if (tenant === undefined) throw new Error("The tenant was not created");
    const address = (person: string) => `${person}@${name}.example.com`.toLowerCase();

    const tables = { users: schema.users, profiles: schema.profiles };
    const actor = { tenantId: tenant.id, actorId: tenant.id };
    const first = await runInScope({ database, tables, actor, bus }, async ({ db }) => {
      const owner = await db.users.insert({ role: "Owner" });
      const person = { name: `${name} Owner`, email: address("owner"), role: "Owner" } as const;
      await db.profiles.insert({ ...person, person: owner.id });
      return { owner: owner.id, system: (await db.users.insert({ role: "System" })).id };
    });

    // Everything else goes through the API.
    const owner = await clientFor(tenant.id, first.owner, "Owner");
    const system = await clientFor(tenant.id, first.system, "System");
    const addUser = async (role: Person) => {
      const input = { name: `${name} ${role}`, email: address(role), role };
      const { person } = value(await owner.api.add_user(input));
      return { person, ...(await clientFor(tenant.id, person, role)) };
    };
    const admin = await addUser("Admin");
    const agent = await addUser("Agent");
    const requester = await addUser("Requester");
    value(await owner.api.set_organization({ name }));
    const project = value(await owner.api.create_project({ name: projectName, key }));
    value(await owner.api.add_project_member({ id: project.id, member: agent.person }));
    const ticket = { project: project.id, title: `Welcome to ${name}`, description: "Try me" };
    value(await requester.api.create_ticket(ticket));

    const people = { Owner: owner, Admin: admin, Agent: agent, Requester: requester };
    return { name, people, system: system.api };
  };

  const tenants = {
    acme: await createTenant("Acme", "Web shop", "SHOP"),
    globex: await createTenant("Globex", "Intranet", "NET"),
  };

  return {
    url: server.url,
    tenants,
    /** Resolves when all listeners have run. */
    idle: () => bus.idle(),
    /** What the scheduler does for one tenant. */
    async remind({ system }: { system: Api }): Promise<void> {
      value(await system.remind_stale_tickets());
    },
    /** One round of the scheduler. */
    async runJobs(): Promise<void> {
      for (const tenant of Object.values(tenants)) await this.remind(tenant);
    },
    close: () => server.close(),
  };
}

function value<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!result.ok) throw new Error(`The API answered ${result.error}`);
  return result.value;
}
