// Errors the runtime throws, and how they and the declared errors map to HTTP status codes.
import { DrizzleQueryError } from "drizzle-orm/errors";

const STATUS = {
  NotAuthenticated: 401,
  Forbidden: 403,
  NotFound: 404,
  Conflict: 409,
  InvalidInput: 422,
  Internal: 500,
} as const;

export type AnankeErrorCode = keyof typeof STATUS;

/**
 * `code`, `status` and `message` are safe to show to a caller. The original error, if any, is in
 * `cause`; it can contain table names and values, so it belongs in logs only.
 */
export class AnankeError extends Error {
  override readonly name = "AnankeError";
  readonly code: AnankeErrorCode;
  readonly status: number;
  constructor(code: AnankeErrorCode, message: string, cause?: unknown) {
    super(message, { cause });
    this.code = code;
    this.status = STATUS[code];
  }
}

/** Status of an error that an endpoint declares and its handler returned. */
export function declaredErrorStatus(error: string): number {
  return error === "NotFound" ? STATUS.NotFound : STATUS.Conflict;
}

export type Operation = "select" | "insert" | "update" | "delete" | "transaction";

/** Turns database errors into AnankeErrors, and leaves every other error as it is. */
export function mapDatabaseError(error: unknown, operation: Operation): unknown {
  if (error instanceof AnankeError) return error;
  const state = sqlState(error);
  if (state === null && !(error instanceof DrizzleQueryError)) return error;
  switch (state) {
    case "23503": // foreign_key_violation
    case "23001": // restrict_violation, which newer PostgreSQL versions use for ON DELETE RESTRICT
      // Deleting fails when something still refers to the row. Writing fails when the row referred
      // to does not exist, or belongs to another tenant: the caller must not learn which.
      return operation === "delete"
        ? new AnankeError("Conflict", "The row is still referenced", error)
        : new AnankeError("NotFound", "A referenced row does not exist", error);
    case "23505": // unique_violation
      return new AnankeError("Conflict", "A row with the same unique value already exists", error);
    default:
      return new AnankeError("Internal", "The database operation failed", error);
  }
}

/** Five characters with at least one digit, unlike Node.js codes such as `EPIPE`. */
const SQLSTATE = /^(?=.*[0-9])[0-9A-Z]{5}$/;

/** The SQLSTATE of a PostgreSQL error, which Drizzle wraps in an error of its own. */
function sqlState(error: unknown): string | null {
  for (let current = error; current instanceof Error; current = current.cause) {
    if ("code" in current && typeof current.code === "string" && SQLSTATE.test(current.code)) {
      return current.code;
    }
  }
  return null;
}
