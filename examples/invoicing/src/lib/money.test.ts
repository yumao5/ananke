import { expect, test } from "vitest";
import { CURRENCIES, formatMoney } from "./money.ts";

test.each([
  [1250, "12.50 EUR"],
  [5, "0.05 EUR"],
  [0, "0.00 EUR"],
  [-1999, "-19.99 EUR"],
])("%i is written as %s", (minor_units, text) => {
  expect(formatMoney({ minor_units, currency: "EUR" })).toBe(text);
});

test.each(CURRENCIES)("%s has two decimals, which formatMoney needs", (currency) => {
  const format = new Intl.NumberFormat("en", { style: "currency", currency });
  expect(format.resolvedOptions().maximumFractionDigits).toBe(2);
});
