// Which endpoint answers a request when several paths match, in a real application.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { createDevAuth, createEventBus, type Database } from "@anankejs/runtime/server";
import { closeTestDatabases, createTestDatabase } from "@anankejs/runtime/testing";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createDirectory, mustRun, write } from "./support/projects.ts";

let directory = "";
/** Without tables: no endpoint here uses `db`, but every request has a transaction. */
let database: Database;
beforeAll(async () => {
  database = await createTestDatabase({});
  directory = createDirectory("routes");
});
afterAll(async () => {
  await closeTestDatabases();
  rmSync(directory, { recursive: true, force: true });
});

// The policies differ too: in the wrong order, a member would be refused, or let in.
const ENDPOINTS = {
  with_param: "GET /a/:x\n  policy is_owner\n  input { x: String }\n  output String",
  other: "GET /b\n  policy is_member\n  output String",
  fixed: "GET /a/new\n  policy is_member\n  output String",
  // Both match /c/d.
  param_first: "GET /:x/d\n  policy is_owner\n  input { x: String }\n  output String",
  param_last: "GET /c/:y\n  policy is_member\n  input { y: String }\n  output String",
};

type Name = keyof typeof ENDPOINTS;
const FIRST: Name[] = ["with_param", "other", "fixed"];
const SECOND: Name[] = ["param_first", "other", "param_last"];

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length < 2) return [[...items]];
  return items.flatMap((item, i) =>
    permutations(items.filter((_, j) => j !== i)).map((rest) => [item, ...rest]),
  );
}

/** Builds an application and returns what answers a path, or the status when nothing does. */
async function build(names: readonly Name[]) {
  const root = join(directory, names.join("-"));
  write(
    root,
    "ananke/contracts/contracts.ananke",
    "roles { Owner Member }\npolicy is_owner = user.role == Owner\n",
  );
  const policy = "policy is_member = user.role in [Owner, Member]\n";
  const endpoints = names.map((name) => `endpoint ${name} ${ENDPOINTS[name]}\n`);
  write(root, "ananke/web/endpoints.ananke", `${policy}${endpoints.join("")}`);
  write(root, "ananke.modules.yaml", "modules:\n  web:\n");
  mustRun(root, "anankec", "build");
  for (const name of names) {
    write(
      root,
      `src/handlers/web/${name}.ts`,
      `import { ok } from "@anankejs/runtime";\nexport default async () => ok("${name}");\n`,
    );
  }
  const { createApp } = await import(join(root, "generated/routes.ts"));
  const logger = { error: () => {} };
  const auth = createDevAuth({ secret: crypto.randomUUID(), roles: ["Owner", "Member"] });
  const app = createApp({ auth, logger, bus: createEventBus(logger), database });
  const identity = { tenantId: crypto.randomUUID(), userId: crypto.randomUUID() };
  return async (role: "Owner" | "Member", path: string): Promise<string | number> => {
    const authorization = `Bearer ${await auth.sign({ ...identity, role })}`;
    const response = await app.request(path, { headers: { authorization } });
    return response.status === 200 ? response.json() : response.status;
  };
}

describe("declared in any order", () => {
  test.each(permutations(FIRST).map((names) => [names.join(", "), names] as const))(
    "%s: a fixed path comes before one with a parameter",
    async (_, names) => {
      const get = await build(names);
      expect(await get("Member", "/a/new")).toBe("fixed");
      expect(await get("Owner", "/a/new")).toBe("fixed");
      expect(await get("Owner", "/a/123")).toBe("with_param");
      expect(await get("Member", "/a/123")).toBe(403);
      expect(await get("Member", "/b")).toBe("other");
    },
  );

  test.each(permutations(SECOND).map((names) => [names.join(", "), names] as const))(
    "%s: the first segment that differs decides",
    async (_, names) => {
      const get = await build(names);
      expect(await get("Member", "/c/d")).toBe("param_last");
      expect(await get("Owner", "/x/d")).toBe("param_first");
      expect(await get("Member", "/x/d")).toBe(403);
    },
  );
});
