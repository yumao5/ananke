// Runs an application on this computer to try it out: `node src/main.ts`. The database is in memory
// and the users are made up, so it is not for production.
import { createServer as createHttpServer, type IncomingMessage } from "node:http";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { createDevAuth } from "./auth.ts";
import { consoleLogger, createEventBus, type EventMap } from "./events.ts";
import type { ServerOptions } from "./http.ts";
import type { Database } from "./scoped-db.ts";
import { fetchClient, type Services, systemClock } from "./services.ts";
import { createTestDatabase, single } from "./testing.ts";

export type DevServerOptions<Role extends string, Events extends EventMap> = {
  /** All of `generated/schema.ts`. */
  schema: Record<string, unknown>;
  /** The server creates a tenant with one user for each of these roles. */
  roles: readonly Role[];
  /** `createApp` of `generated/routes.ts`. */
  createApp(options: ServerOptions<Role, Events> & Services): {
    fetch(request: Request): Response | Promise<Response>;
  };
  /** 0 takes a free port. */
  port?: number;
  /** Receives what a person should see, such as the tokens. Default: the terminal. */
  print?: (text: string) => void;
};

const Ids = z.object({ rows: z.array(z.object({ id: z.string() })) });

export async function startDevServer<const Role extends string, Events extends EventMap>({
  schema,
  roles,
  createApp,
  port = 3000,
  print = console.log,
}: DevServerOptions<Role, Events>) {
  const database = await createTestDatabase(schema);
  const auth = createDevAuth({ secret: crypto.randomUUID(), roles });
  const app = createApp({
    database,
    auth,
    bus: createEventBus<Events>(consoleLogger),
    logger: consoleLogger,
    email: {
      async send({ to, subject, text }) {
        print(`Email to ${to}: ${subject}\n${text}\n`);
      },
    },
    http: fetchClient,
    clock: systemClock,
  });

  const tenantId = await insertId(database, sql`insert into tenants default values returning id`);
  const tokens = new Map<Role, string>();
  for (const role of roles) {
    const userId = await insertId(
      database,
      sql`insert into users (tenant_id, role) values (${tenantId}, ${role}) returning id`,
    );
    tokens.set(role, await auth.sign({ tenantId, userId, role }, { expiresIn: "30d" }));
  }

  const server = createHttpServer(async (incoming, outgoing) => {
    try {
      const response = await app.fetch(await toRequest(incoming));
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      consoleLogger.error("Could not handle the request", { error });
      if (!outgoing.headersSent) outgoing.writeHead(500);
      outgoing.end();
    }
  });
  // Only for this computer: whoever has a token from the terminal can do everything.
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const address = server.address();
  const actualPort = typeof address === "object" && address !== null ? address.port : port;
  const url = `http://127.0.0.1:${actualPort}`;
  print(`Listening on ${url}. The data is gone when the server stops.\n`);
  for (const [role, token] of tokens) print(`Token of the ${role}:\n${token}\n`);

  return {
    url,
    tokens,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error === undefined ? resolve() : reject(error)));
        server.closeAllConnections();
      }),
  };
}

async function insertId(database: Database, statement: ReturnType<typeof sql>): Promise<string> {
  return single(Ids.parse(await database.execute(statement)).rows).id;
}

async function toRequest(incoming: IncomingMessage): Promise<Request> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of incoming) chunks.push(chunk);
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) {
    for (const item of [value ?? []].flat()) headers.append(name, item);
  }
  const { method = "GET", url = "/" } = incoming;
  const hasBody = method !== "GET" && method !== "HEAD";
  return new Request(`http://127.0.0.1${url}`, {
    method,
    headers,
    ...(hasBody ? { body: Buffer.concat(chunks) } : {}),
  });
}
