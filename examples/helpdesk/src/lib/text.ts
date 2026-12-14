export const MAX_TITLE = 200;
export const MAX_TEXT = 10_000;

/** The text without spaces around it, or null when it is empty or too long. */
export function cleanText(text: string, max: number): string | null {
  const clean = text.trim();
  return clean === "" || clean.length > max ? null : clean;
}
