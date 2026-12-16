import { daysBetween, nextBillingOnOrAfter } from "./dates";
import type { Subscription } from "./types";

export interface Upcoming {
  sub: Subscription;
  date: string;
  daysLeft: number;
}

/** Active, date-based subscriptions sorted by their next billing date. */
export function upcomingBillings(subs: Subscription[], today: string): Upcoming[] {
  return subs
    .filter((s) => s.status === "active" && s.nextBillingDate && s.billingCycle !== "usage")
    .map((s) => {
      const date = nextBillingOnOrAfter(s.nextBillingDate!, s.billingCycle, today);
      return { sub: s, date, daysLeft: daysBetween(today, date) };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Billings that fall inside each subscription's own reminder window. */
export function dueReminders(subs: Subscription[], today: string): Upcoming[] {
  return upcomingBillings(subs, today).filter((u) => u.daysLeft <= u.sub.remindDaysBefore);
}
