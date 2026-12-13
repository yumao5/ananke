import { SignJWT, UnsecuredJWT } from "jose";
import { describe, expect, test } from "vitest";
import { AnankeError, err, ok } from "../src/index.ts";
import { createDevAuth, declaredErrorStatus } from "../src/server.ts";

// Long enough for HS512 too, so that the algorithm alone decides in the test below.
const secret = "a development secret for the tests, at least 64 bytes long, as HS512 needs";
const auth = createDevAuth({ secret, roles: ["Owner", "Member"] });
const identity = {
  tenantId: crypto.randomUUID(),
  userId: crypto.randomUUID(),
  role: "Owner",
} as const;
const key = (text: string) => new TextEncoder().encode(text);

const authenticate = (authorization?: string) =>
  auth.authenticate(
    new Request(
      "http://localhost/",
      authorization === undefined ? {} : { headers: { authorization } },
    ),
  );

/** A token with other claims than `sign` would allow. */
const token = (claims: Record<string, unknown>, { alg = "HS256", signedWith = secret } = {}) =>
  new SignJWT({
    sub: identity.userId,
    tenantId: identity.tenantId,
    role: "Owner",
    exp: 4e9,
    ...claims,
  })
    .setProtectedHeader({ alg })
    .sign(key(signedWith));

describe("development auth", () => {
  test("accepts its own tokens", async () => {
    expect(await authenticate(`Bearer ${await auth.sign(identity)}`)).toEqual(identity);
    expect(await authenticate(`Bearer ${await token({})}`)).toEqual(identity);
  });

  test("rejects requests without a bearer token", async () => {
    const valid = await auth.sign(identity);
    for (const header of [
      undefined,
      "",
      "Bearer",
      "Bearer ",
      valid,
      `Basic ${valid}`,
      "Bearer x.y.z",
    ]) {
      expect(await authenticate(header)).toBeNull();
    }
  });

  test.each<[string, () => string | Promise<string>]>([
    ["another secret", () => token({}, { signedWith: secret.toUpperCase() })],
    ["another algorithm", () => token({}, { alg: "HS512" })],
    [
      "no signature",
      () => new UnsecuredJWT({ ...identity, sub: identity.userId, exp: 4e9 }).encode(),
    ],
    ["an expired token", () => auth.sign(identity, { expiresIn: "-1m" })],
    ["no expiry", () => token({ exp: undefined })],
    ["no user", () => token({ sub: undefined })],
    ["a user id that is not a UUID", () => token({ sub: "1" })],
    ["no tenant", () => token({ tenantId: undefined })],
    ["a tenant id that is not a UUID", () => token({ tenantId: ["x"] })],
    ["no role", () => token({ role: undefined })],
    ["an undeclared role", () => token({ role: "Root" })],
  ])("rejects %s", async (_, create) => {
    expect(await authenticate(`Bearer ${await create()}`)).toBeNull();
  });

  test("needs a secret of at least 32 bytes", () => {
    expect(() => createDevAuth({ secret: "short", roles: ["Owner"] })).toThrow("at least 32 bytes");
  });
});

describe("results and errors", () => {
  test("results cannot be written as plain objects", () => {
    expect(ok(1)).toMatchObject({ ok: true, value: 1 });
    expect(err("Gone")).toMatchObject({ ok: false, error: "Gone" });
    // @ts-expect-error only ok() creates one
    const literal: ReturnType<typeof ok<number>> = { ok: true, value: 1 };
    expect(literal).not.toEqual(expect.any(ok(1).constructor));
  });

  test("statuses follow the spec", () => {
    expect(["NotFound", "AlreadySent"].map(declaredErrorStatus)).toEqual([404, 409]);
    const codes = ["NotAuthenticated", "Forbidden", "NotFound", "InvalidInput"] as const;
    expect(codes.map((code) => new AnankeError(code, "").status)).toEqual([401, 403, 404, 422]);
  });
});
