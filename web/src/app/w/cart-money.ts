import { formatMoney, type CurrencyCode } from "@/lib/money";

export type CartRates = Record<string, number> | null;

// Display only. Cart items, order creation and payment snapshots stay in their original units.
export function cartPrices(currency: CurrencyCode, rates: CartRates, locale: string) {
  const usable = (n: number | undefined) => typeof n === "number" && Number.isFinite(n) && n > 0;
  const converted = currency !== "VND" && usable(rates?.VND) && usable(rates?.[currency]);
  const base = (amount: number) => formatMoney(amount, "VND", null, locale);
  const display = (amount: number) => converted ? formatMoney(amount, currency, rates, locale) : base(amount);
  return {base, display, converted};
}
