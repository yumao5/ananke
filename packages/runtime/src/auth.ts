// Who is making a request. Applications provide an AuthAdapter; the one here is for development.
import { errors, jwtVerify, SignJWT } from "jose";

/** The signed-in user. One identity belongs to exactly one tenant. */
export type Identity<Role extends string = string> = {
  tenantId: string;
  userId: string;
  role: Role;
};

export type AuthAdapter<Role extends string = string> = {
  /** Returns null when the request has no valid credentials; the caller then gets a 401. */
  authenticate(request: Request): Promise<Identity<Role> | null>;
};

export type DevAuth<Role extends string> = AuthAdapter<Role> & {
  /** Creates a token for `Authorization: Bearer <token>`. */
  sign(identity: Identity<Role>, options?: { expiresIn?: string }): Promise<string>;
};

const MIN_SECRET_BYTES = 32;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Development auth: HS256 JSON Web Tokens with the claims `sub` (user id), `tenantId` and `role`.
 * Anyone with the secret can sign in as anyone, so use a real identity provider in production.
 */
export function createDevAuth<const Role extends string>(options: {
  secret: string;
  roles: readonly Role[];
}): DevAuth<Role> {
  const key = new TextEncoder().encode(options.secret);
  if (key.length < MIN_SECRET_BYTES) {
    throw new Error(`The auth secret must be at least ${MIN_SECRET_BYTES} bytes long`);
  }
  return {
    async authenticate(request) {
      const header = request.headers.get("authorization") ?? "";
      const token = /^Bearer ([^\s]+)$/i.exec(header)?.[1];
      if (token === undefined) return null;
      try {
        const { payload } = await jwtVerify(token, key, {
          algorithms: ["HS256"],
          requiredClaims: ["exp", "sub"],
        });
        const { sub: userId, tenantId, role: claimed } = payload;
        const role = options.roles.find((candidate) => candidate === claimed);
        if (typeof userId !== "string" || !UUID.test(userId)) return null;
        if (typeof tenantId !== "string" || !UUID.test(tenantId)) return null;
        return role === undefined ? null : { tenantId, userId, role };
      } catch (error) {
        if (error instanceof errors.JOSEError) return null;
        throw error;
      }
    },
    sign({ tenantId, userId, role }, { expiresIn = "1h" } = {}) {
      return new SignJWT({ tenantId, role })
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(userId)
        .setIssuedAt()
        .setExpirationTime(expiresIn)
        .sign(key);
    },
  };
}
