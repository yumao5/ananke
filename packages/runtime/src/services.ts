// The side effects besides the database that `uses` can declare, as handlers see them on ctx.

export type EmailMessage = { to: string; subject: string; text: string };
export type EmailSender = { send(message: EmailMessage): Promise<void> };

export type HttpClient = { fetch(url: string | URL, init?: RequestInit): Promise<Response> };

export type Clock = { now(): Date };

/** By their names in `uses`. An application provides the ones its declarations use. */
export type Services = { email: EmailSender; http: HttpClient; clock: Clock };

export const systemClock: Clock = { now: () => new Date() };

export const fetchClient: HttpClient = { fetch: (url, init) => fetch(url, init) };
