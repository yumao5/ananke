// What a handler returns: a value, or one of the errors its endpoint declares.
//
// These are classes rather than plain objects so that a transaction can tell a returned error from
// a row that happens to have a field named `ok`, and so that nobody builds one by hand.

export class Ok<T> {
  readonly ok = true;
  readonly value: T;
  // A private field makes the type nominal: `{ ok: true, value }` does not match it.
  readonly #brand = true;
  constructor(value: T) {
    this.value = value;
  }
  static is(value: unknown): value is Ok<unknown> {
    return typeof value === "object" && value !== null && #brand in value;
  }
}

export class Err<E extends string> {
  readonly ok = false;
  /** Name of the error, as declared after `errors`. */
  readonly error: E;
  readonly #brand = true;
  constructor(error: E) {
    this.error = error;
  }
  static is(value: unknown): value is Err<string> {
    return typeof value === "object" && value !== null && #brand in value;
  }
}

export type Result<T, E extends string = never> = Ok<T> | Err<E>;

export function ok<T>(value: T): Ok<T> {
  return new Ok(value);
}

/** Returning this from a handler or a transaction rolls back its writes and discards its events. */
export function err<const E extends string>(error: E): Err<E> {
  return new Err(error);
}
