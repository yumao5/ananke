// Runs the application on this computer, with an empty database in memory: `pnpm dev`.
import { startDevServer } from "@anankejs/runtime/dev";
import { createApp } from "../generated/routes.ts";
import * as schema from "../generated/schema.ts";

const { PORT = "3000" } = process.env;
await startDevServer({
  schema,
  roles: ["Owner", "Admin", "Member"],
  createApp,
  port: Number(PORT),
});
