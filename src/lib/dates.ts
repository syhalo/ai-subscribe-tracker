// Pure date helpers. All dates are local calendar days as "YYYY-MM-DD".

import type { BillingCycle } from "./catalog";

export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseISODate(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/**
 * Add months while keeping the billing "anchor" day, clamped to month length
 * (Jan 31 + 1 month -> Feb 28/29, then Mar 31 again when anchorDay is 31).
 */
export function addMonths(date: string, months: number, anchorDay?: number): string {
  const d = parseISODate(date);
  const anchor = anchorDay ?? d.getDate();
  const total = d.getFullYear() * 12 + d.getMonth() + months;
  const year = Math.floor(total / 12);
  const month = total % 12;
  const day = Math.min(anchor, daysInMonth(year, month));
  return toISODate(new Date(year, month, day));
}

export function cycleMonths(cycle: BillingCycle): number {
  return cycle === "yearly" ? 12 : 1;
}

/**
 * The next billing date on or after `today`. A stored date in the past is
 * rolled forward by whole cycles, so users only enter it once.
 */
export function nextBillingOnOrAfter(
  stored: string,
  cycle: BillingCycle,
  today: string,
): string {
  if (cycle === "usage") return stored;
  const anchor = parseISODate(stored).getDate();
  const step = cycleMonths(cycle);
  let current = stored;
  let n = 0;
  while (current < today) {
    n += step;
    current = addMonths(stored, n, anchor);
  }
  return current;
}

export function daysBetween(from: string, to: string): number {
  const ms = parseISODate(to).getTime() - parseISODate(from).getTime();
  return Math.round(ms / 86_400_000);
}

export function startOfMonth(today: string): string {
  return today.slice(0, 8) + "01";
}

export function todayISO(): string {
  return toISODate(new Date());
}
