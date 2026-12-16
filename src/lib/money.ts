import type { Settings, Subscription } from "./types";

export function convert(amount: number, from: string, settings: Settings): number {
  const to = settings.baseCurrency;
  if (from === to) return amount;
  if (from === "USD" && to === "KRW") return amount * settings.usdToKrw;
  if (from === "KRW" && to === "USD") return amount / settings.usdToKrw;
  // Unknown currency: show as-is rather than guess a rate.
  return amount;
}

/** Fixed monthly cost of a subscription in its own currency (yearly / 12, usage = 0). */
export function monthlyFixed(sub: Pick<Subscription, "price" | "billingCycle" | "status">): number {
  if (sub.status !== "active") return 0;
  if (sub.billingCycle === "yearly") return sub.price / 12;
  if (sub.billingCycle === "monthly") return sub.price;
  return 0;
}

export function formatMoney(amount: number, currency: string): string {
  const digits = currency === "KRW" ? 0 : 2;
  return new Intl.NumberFormat("ko-KR", {
    style: "currency",
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
}
