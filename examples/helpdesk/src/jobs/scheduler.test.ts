import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { schedule } from "./scheduler.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

test("runs the job for every tenant, also when it fails for one", async () => {
  const ran: string[] = [];
  const report = vi.fn();
  const job = async (tenant: string) => {
    ran.push(tenant);
    if (tenant === "Acme") throw new Error("No connection");
  };
  const stop = schedule({ tenants: ["Acme", "Globex"], everyMs: 1000, job, report });
  await vi.advanceTimersByTimeAsync(2000);
  expect(ran).toEqual(["Acme", "Globex", "Acme", "Globex"]);
  expect(report).toHaveBeenCalledTimes(2);
  expect(report).toHaveBeenCalledWith("Acme", new Error("No connection"));
  stop();
  await vi.advanceTimersByTimeAsync(5000);
  expect(ran).toHaveLength(4);
});

test("a round does not start while the last one is running", async () => {
  let running = 0;
  const job = async () => {
    running += 1;
    expect(running).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 2500));
    running -= 1;
  };
  const report = vi.fn();
  const stop = schedule({ tenants: ["Acme"], everyMs: 1000, job, report });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(report).not.toHaveBeenCalled();
  stop();
});
