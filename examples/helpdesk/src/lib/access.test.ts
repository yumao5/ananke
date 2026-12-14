import { expect, test } from "vitest";
import { canSeeTicket, ticketFilter } from "./access.ts";

const ticket = { project: "web", requester: "rosa" };

test.each([
  ["Owner", "olga", [], true],
  ["Admin", "adam", [], true],
  ["Agent", "aisha", ["web"], true],
  ["Agent", "otto", ["app"], false],
  ["Agent", "rosa", [], false],
  ["Requester", "rosa", [], true],
  ["Requester", "sven", ["web"], false],
  ["System", "cron", ["web"], false],
] as const)("%s %s, member of %j, can see the ticket: %s", (role, userId, projects, expected) => {
  expect(canSeeTicket({ role, userId }, ticket, projects)).toBe(expected);
});

test("the filter for lists has the same rules", () => {
  expect(ticketFilter({ role: "Owner", userId: "olga" }, [])).toEqual({});
  expect(ticketFilter({ role: "Agent", userId: "aisha" }, ["web"])).toEqual({ project: ["web"] });
  expect(ticketFilter({ role: "Requester", userId: "rosa" }, [])).toEqual({ requester: "rosa" });
  expect(ticketFilter({ role: "System", userId: "cron" }, ["web"])).toEqual({ project: [] });
});
