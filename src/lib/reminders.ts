import { daysBetween, nextBillingOnOrAfter } from "./dates";
import type { Subscription } from "./types";

export interface Upcoming {
  sub: Subscription;
  date: string;
  daysLeft: number;
  /** What this billing will charge, with a scheduled change applied. */
  plan: string;
  price: number;
  /** True when the plan/price differs from today's because of a scheduled change. */
  changed: boolean;
}

/**
 * Plan and price charged on `billingDate`, taking a scheduled change into
 * account. Returns null when a scheduled cancellation means no charge.
 */
export function chargeOn(
  sub: Subscription,
  billingDate: string,
): { plan: string; price: number; changed: boolean } | null {
  const pendingApplies =
    sub.pendingAction != null && sub.pendingEffectiveDate != null && sub.pendingEffectiveDate <= billingDate;
  if (pendingApplies && sub.pendingAction === "cancel") return null;
  if (pendingApplies && sub.pendingAction === "change") {
    return {
      plan: sub.pendingPlan ?? sub.plan,
      price: sub.pendingPrice ?? sub.price,
      changed: true,
    };
  }
  return { plan: sub.plan, price: sub.price, changed: false };
}

/** Active, date-based subscriptions sorted by their next billing date. */
export function upcomingBillings(subs: Subscription[], today: string): Upcoming[] {
  const out: Upcoming[] = [];
  for (const s of subs) {
    if (s.status !== "active" || !s.nextBillingDate || s.billingCycle === "usage") continue;
    const date = nextBillingOnOrAfter(s.nextBillingDate, s.billingCycle, today);
    const charge = chargeOn(s, date);
    if (!charge) continue;
    out.push({ sub: s, date, daysLeft: daysBetween(today, date), ...charge });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Billings that fall inside each subscription's own reminder window. */
export function dueReminders(subs: Subscription[], today: string): Upcoming[] {
  return upcomingBillings(subs, today).filter((u) => u.daysLeft <= u.sub.remindDaysBefore);
}
