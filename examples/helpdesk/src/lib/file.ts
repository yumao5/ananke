export const MAX_BYTES = 1_000_000;

const NAME = /^[^/\\\p{Cc}]{1,200}$/u;
const CONTENT_TYPE = /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** The size of a file in bytes, or what is wrong with it. */
export function checkFile(file: {
  name: string;
  content_type: string;
  base64: string;
}): number | "InvalidFile" | "TooLarge" {
  const { name, content_type, base64 } = file;
  if (!NAME.test(name) || !CONTENT_TYPE.test(content_type)) return "InvalidFile";
  if (base64.length % 4 !== 0 || !BASE64.test(base64)) return "InvalidFile";
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  const bytes = (base64.length / 4) * 3 - padding;
  return bytes > MAX_BYTES ? "TooLarge" : bytes;
}
