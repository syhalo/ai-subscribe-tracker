import { describe, expect, it } from "vitest";
import { addMonths, daysBetween, nextBillingOnOrAfter } from "./dates";
import { convert, monthlyFixed } from "./money";
import { dueReminders, upcomingBillings } from "./reminders";
import { bucketDay, monthTotals } from "./usage";
import { DEFAULT_SETTINGS, type Subscription } from "./types";

const sub = (over: Partial<Subscription>): Subscription => ({
  id: 1,
  serviceId: "claude",
  name: "Claude",
  plan: "Pro",
  price: 20,
  currency: "USD",
  billingCycle: "monthly",
  nextBillingDate: "2026-12-20",
  status: "active",
  billingUrl: "",
  usageProvider: null,
  remindDaysBefore: 3,
  notes: "",
  pendingAction: null,
  pendingPlan: null,
  pendingPrice: null,
  pendingEffectiveDate: null,
  createdAt: "",
  updatedAt: "",
  ...over,
});

describe("dates", () => {
  it("clamps month ends and keeps the anchor day", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-01-31", 2)).toBe("2026-03-31");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2026-11-15", 3)).toBe("2027-02-15");
  });

  it("rolls a past billing date forward by whole cycles", () => {
    expect(nextBillingOnOrAfter("2026-10-31", "monthly", "2026-12-16")).toBe("2026-12-31");
    expect(nextBillingOnOrAfter("2026-12-16", "monthly", "2026-12-16")).toBe("2026-12-16");
    expect(nextBillingOnOrAfter("2025-03-01", "yearly", "2026-12-16")).toBe("2027-03-01");
    expect(nextBillingOnOrAfter("2027-01-05", "monthly", "2026-12-16")).toBe("2027-01-05");
  });

  it("counts days", () => {
    expect(daysBetween("2026-12-16", "2026-12-20")).toBe(4);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
  });
});

describe("money", () => {
  it("normalizes yearly to monthly and skips canceled/usage", () => {
    expect(monthlyFixed(sub({ billingCycle: "yearly", price: 120 }))).toBe(10);
    expect(monthlyFixed(sub({ status: "canceled" }))).toBe(0);
    expect(monthlyFixed(sub({ billingCycle: "usage" }))).toBe(0);
  });

  it("converts with the user's rate", () => {
    expect(convert(20, "USD", DEFAULT_SETTINGS)).toBe(20 * DEFAULT_SETTINGS.usdToKrw);
    expect(convert(14000, "KRW", { ...DEFAULT_SETTINGS, baseCurrency: "USD", usdToKrw: 1400 })).toBe(10);
  });
});

describe("reminders", () => {
  const subs = [
    sub({ id: 1, nextBillingDate: "2026-12-18", remindDaysBefore: 3 }),
    sub({ id: 2, nextBillingDate: "2026-12-30", remindDaysBefore: 3 }),
    sub({ id: 3, nextBillingDate: "2026-12-17", status: "canceled" }),
    sub({ id: 4, billingCycle: "usage", nextBillingDate: null }),
  ];
  it("sorts upcoming active billings", () => {
    expect(upcomingBillings(subs, "2026-12-16").map((u) => u.sub.id)).toEqual([1, 2]);
  });
  it("only returns billings inside the reminder window", () => {
    const due = dueReminders(subs, "2026-12-16");
    expect(due.map((u) => [u.sub.id, u.daysLeft])).toEqual([[1, 2]]);
  });
});

describe("usage", () => {
  it("normalizes provider buckets to UTC days", () => {
    expect(bucketDay("1765843200")).toBe("2025-12-16");
    expect(bucketDay("2026-12-01T00:00:00Z")).toBe("2026-12-01");
  });
  it("sums a month per provider", () => {
    const t = monthTotals(
      [
        { provider: "openai", day: "2026-12-01", usd: 1.5 },
        { provider: "openai", day: "2026-12-02", usd: 2 },
        { provider: "openai", day: "2026-11-30", usd: 9 },
        { provider: "anthropic", day: "2026-12-02", usd: 4 },
      ],
      "2026-12",
    );
    expect(t).toEqual({ openai: 3.5, anthropic: 4 });
  });
});

describe("scheduled changes", () => {
  it("charges the new price from the effective date", () => {
    const s = sub({
      id: 9,
      plan: "Max 5x",
      price: 100,
      nextBillingDate: "2026-12-20",
      pendingAction: "change",
      pendingPlan: "Pro",
      pendingPrice: 20,
      pendingEffectiveDate: "2026-12-20",
    });
    const [u] = upcomingBillings([s], "2026-12-16");
    expect(u).toMatchObject({ plan: "Pro", price: 20, changed: true, date: "2026-12-20" });
  });
  it("keeps today's price before the effective date", () => {
    const s = sub({ price: 100, nextBillingDate: "2026-12-20", pendingAction: "change", pendingPlan: "Pro", pendingPrice: 20, pendingEffectiveDate: "2027-01-20" });
    expect(upcomingBillings([s], "2026-12-16")[0]).toMatchObject({ price: 100, changed: false });
  });
  it("drops a billing that a scheduled cancellation removes", () => {
    const s = sub({ nextBillingDate: "2026-12-20", pendingAction: "cancel", pendingEffectiveDate: "2026-12-20" });
    expect(upcomingBillings([s], "2026-12-16")).toEqual([]);
  });
});
