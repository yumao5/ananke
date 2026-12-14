// What handlers may import: nothing here reaches the database, the network or the environment.
// Everything that starts or configures an application is in server.ts.
export type { Identity } from "./auth.ts";
export { AnankeError, type AnankeErrorCode } from "./errors.ts";
export type { EventEnvelope } from "./events.ts";
export { Err, err, Ok, ok, type Result } from "./result.ts";
export type { Emit, ScopedDb } from "./scope.ts";
export type {
  Changes,
  Filter,
  NewRow,
  Query,
  ReadOnlyTable,
  ReadTable,
  Row,
  Tables,
  Where,
  WriteTable,
} from "./scoped-db.ts";
export type { Clock, EmailMessage, EmailSender, HttpClient, Services } from "./services.ts";
export const RUNTIME_VERSION = "0.1.0-alpha.1";
