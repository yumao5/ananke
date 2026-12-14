import { beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../../../generated/testing.ts";
import * as types from "../../../generated/types.ts";
import { createDesk, failure, success } from "../../test-desk.ts";
import { MAX_MATCHES } from "./search_tickets.ts";

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});

describe("search_tickets", () => {
  test("finds tickets that have all words, in any order", async () => {
    const { users, openTicket } = await createDesk(app);
    await openTicket({ title: "Printer on fire", description: "Send help" });
    await openTicket({ title: "Printer out of paper", description: "" });
    await openTicket({ title: "打印机着火了", description: "" });
    const search = async (query: string, rest: Record<string, unknown> = {}) => {
      const result = await app.call("search_tickets", users.Agent, { query, ...rest });
      return success(result, types.SearchTicketsOutput).map(({ title }) => title);
    };
    expect(await search("FIRE printer")).toEqual(["Printer on fire"]);
    expect(await search("help")).toEqual(["Printer on fire"]);
    expect((await search("printer")).sort()).toEqual(["Printer on fire", "Printer out of paper"]);
    expect(await search("打印机")).toEqual(["打印机着火了"]);
    expect(await search("printer", { limit: 1, offset: 1 })).toHaveLength(1);
    expect(await search("printer unicorn")).toEqual([]);
    expect(await search(" ! ")).toEqual([]);
    // Only whole words. GAPS.md says why.
    expect(await search("print")).toEqual([]);
  });

  test("finds nothing that the caller may not see", async () => {
    const [a, b] = [await createDesk(app), await createDesk(app)];
    await a.openTicket({ title: "Secret" });
    const { users } = a;
    const count = async (user: typeof users.Agent) => {
      const result = await app.call("search_tickets", user, { query: "secret" });
      return success(result, types.SearchTicketsOutput).length;
    };
    expect(await count(users.Requester)).toBe(1);
    expect(await count(users.stranger)).toBe(0);
    expect(await count(users.outsider)).toBe(0);
    expect(await count(b.users.Owner)).toBe(0);
  });

  test("asks for another word when one is in too many tickets", async () => {
    const { id: tenant, users, openTicket } = await createDesk(app);
    const { id: ticket } = await openTicket();
    await app.inTenant(tenant, async (db) => {
      for (let i = 0; i <= MAX_MATCHES; i += 1)
        await db.ticketWords.insert({ ticket, word: "the" });
    });
    const search = (query: string) => app.call("search_tickets", users.Agent, { query });
    expect(await search("the")).toEqual(failure("TooManyMatches"));
    expect(success(await search("the printer"), types.SearchTicketsOutput)).toHaveLength(1);
    expect(success(await search("printer the"), types.SearchTicketsOutput)).toHaveLength(1);
  });
});
