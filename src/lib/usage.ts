import type { UsageProvider } from "./catalog";
import { fetchApiCosts } from "./platform";
import { saveUsage } from "./repo";
import type { UsageDay } from "./types";

/** Normalize a provider bucket start (unix seconds or RFC 3339) to a UTC day. */
export function bucketDay(bucketStart: string): string {
  const d = /^\d+$/.test(bucketStart) ? new Date(Number(bucketStart) * 1000) : new Date(bucketStart);
  return d.toISOString().slice(0, 10);
}

/** Fetch daily costs since the first day of the previous month (UTC) and store them. */
export async function refreshUsage(provider: UsageProvider, now = new Date()): Promise<UsageDay[]> {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const raw = await fetchApiCosts(provider, {
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    startUnix: Math.floor(start.getTime() / 1000),
    endUnix: Math.floor(end.getTime() / 1000),
  });
  const byDay = new Map<string, number>();
  for (const r of raw) byDay.set(bucketDay(r.bucketStart), (byDay.get(bucketDay(r.bucketStart)) ?? 0) + r.usd);
  const days = [...byDay].map(([day, usd]) => ({ provider, day, usd }));
  await saveUsage(days);
  return days;
}

/** Sum of usage for the given month prefix ("YYYY-MM"), per provider. */
export function monthTotals(days: UsageDay[], monthPrefix: string): Partial<Record<UsageProvider, number>> {
  const out: Partial<Record<UsageProvider, number>> = {};
  for (const d of days) {
    if (d.day.startsWith(monthPrefix)) out[d.provider] = (out[d.provider] ?? 0) + d.usd;
  }
  return out;
}
