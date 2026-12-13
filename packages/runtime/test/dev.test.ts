import { afterEach, expect, test } from "vitest";
import { createClient } from "../../compiler/test/apps/invoicing/generated/client.ts";
import { createApp } from "../../compiler/test/apps/invoicing/generated/routes.ts";
import * as schema from "../../compiler/test/apps/invoicing/generated/schema.ts";
import { startDevServer } from "../src/dev.ts";

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
});

test("serves the application over HTTP, with a user for every role", async () => {
  const printed: string[] = [];
  const server = await startDevServer({
    schema,
    roles: ["Owner", "Member"],
    createApp,
    port: 0,
    print: (text) => printed.push(text),
  });
  close = server.close;
  expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  expect(printed.join("\n")).toContain(server.tokens.get("Owner"));

  // The generated client, this time over a real connection.
  const as = (role: "Owner" | "Member" | null) =>
    createClient({
      baseUrl: server.url,
      token: () => (role === null ? null : (server.tokens.get(role) ?? null)),
    });
  const input = { id: crypto.randomUUID() };
  expect(await as(null).list_plans()).toEqual({ ok: true, value: [] });
  expect(await as(null).send_invoice(input)).toMatchObject({ status: 401 });
  expect(await as("Member").send_invoice(input)).toMatchObject({ status: 403 });
  expect(await as("Owner").send_invoice(input)).toMatchObject({ status: 404, error: "NotFound" });
  expect(await as("Owner").send_invoice({ id: "ü" })).toMatchObject({ status: 422 });

  // A request that cannot be handled does not stop the server.
  expect((await fetch(server.url, { method: "OPTIONS" })).status).toBe(404);
});

test("passes on the method, the path and the body", async () => {
  const server = await startDevServer({
    schema,
    roles: ["Owner"],
    createApp: () => ({
      fetch: async (request) =>
        new Response(`${request.method} ${new URL(request.url).search} ${await request.text()}`),
    }),
    port: 0,
    print: () => {},
  });
  close = server.close;
  const body = "ü".repeat(100_000);
  const response = await fetch(`${server.url}/a?b=%20`, { method: "PUT", body });
  expect(await response.text()).toBe(`PUT ?b=%20 ${body}`);
});

test("says when the port is taken", async () => {
  const options = { schema, roles: ["Owner"], createApp, print: () => {} } as const;
  const server = await startDevServer({ ...options, port: 0 });
  close = server.close;
  const port = Number(new URL(server.url).port);
  await expect(startDevServer({ ...options, port })).rejects.toThrow("EADDRINUSE");
});
