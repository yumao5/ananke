import type { Money } from "../../generated/types.ts";

/**
 * The currencies of this application. `formatMoney` writes two decimals, so only currencies with two
 * belong here: 1250 is 12.50 EUR, but 1250 JPY (no decimals) and 1.250 KWD (three).
 */
export const CURRENCIES: readonly string[] = ["EUR", "GBP", "USD"];

/** An amount that can be invoiced: more than nothing, in a currency that is supported. */
export function isInvoiceable({ minor_units, currency }: Money): boolean {
  return minor_units > 0 && CURRENCIES.includes(currency);
}

/** `12.50 EUR`, for the currencies above. */
export function formatMoney({ minor_units, currency }: Money): string {
  const sign = minor_units < 0 ? "-" : "";
  const digits = String(Math.abs(minor_units)).padStart(3, "0");
  return `${sign}${digits.slice(0, -2)}.${digits.slice(-2)} ${currency}`;
}
