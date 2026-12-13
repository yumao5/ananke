// `anankec explain`: looks an error code up in docs/errors.md.
import { readFileSync } from "node:fs";
import { DOCUMENTS } from "./assets.ts";

export function readErrorReference(): string {
  return readFileSync(new URL("docs/errors.md", DOCUMENTS), "utf8");
}

/** All codes in the reference. */
export function errorCodes(reference: string): string[] {
  return [...reference.matchAll(/^\| (L\d{3}) \|/gm)].map((match) => match[1] ?? "");
}

/** The section on a code, or null when the code does not exist. */
export function explain(code: string, reference: string): string | null {
  const wanted = code.toUpperCase();
  if (!errorCodes(reference).includes(wanted)) return null;
  const section = reference.split(/^## /m).find((part) => part.startsWith(`${wanted}: `));
  return section === undefined ? null : `${section.trim()}\n`;
}
