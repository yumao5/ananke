// Runs the application on this computer, with two tenants in a database in memory: `pnpm dev`.
import { systemClock } from "@anankejs/runtime/server";
import { startHelpdesk } from "./dev-server.ts";
import { schedule } from "./jobs/scheduler.ts";

const { PORT = "3000", JOBS_EVERY_MS = "60000" } = process.env;

const desk = await startHelpdesk({
  port: Number(PORT),
  clock: systemClock,
  email: {
    async send({ to, subject, text }) {
      console.log(`Email to ${to}: ${subject}\n${text}\n`);
    },
  },
});

schedule({
  tenants: Object.values(desk.tenants),
  everyMs: Number(JOBS_EVERY_MS),
  job: (tenant) => desk.remind(tenant),
  report: ({ name }, error) => console.error(`The job failed for ${name}`, error),
});

console.log(`Listening on ${desk.url}. The data is gone when the server stops.\n`);
for (const { name, people } of Object.values(desk.tenants)) {
  for (const [role, { token }] of Object.entries(people)) {
    console.log(`${name} ${role}:\n${token}\n`);
  }
}
