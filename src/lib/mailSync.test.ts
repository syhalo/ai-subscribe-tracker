import { describe, expect, it } from "vitest";
import type { Detection } from "./mailParser";
import { imapDate, planDetection, previewPlans } from "./mailSync";
import type { Subscription } from "./types";

const det = (over: Partial<Detection>): Detection => ({
  mailId: "m1",
  subject: "receipt",
  mailDate: "2026-12-01",
  kind: "receipt",
  serviceId: "claude",
  serviceName: "Claude",
  plan: "Max 5x",
  amount: 100,
  currency: "USD",
  cycle: "monthly",
  date: "2026-12-01",
  fromAmount: null,
  confidence: "high",
  ...over,
});

const sub = (over: Partial<Subscription>): Subscription => ({
  id: 7,
  serviceId: "claude",
  name: "Claude",
  plan: "Max 5x",
  price: 100,
  currency: "USD",
  billingCycle: "monthly",
  nextBillingDate: "2026-12-01",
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

describe("planDetection", () => {
  it("creates a subscription from the first receipt", () => {
    const p = planDetection(det({}), []);
    expect(p.op).toBe("create");
    if (p.op === "create") {
      expect(p.input).toMatchObject({ serviceId: "claude", plan: "Max 5x", price: 100, nextBillingDate: "2027-01-01" });
    }
  });

  it("rolls the next billing date forward on a renewal receipt", () => {
    const p = planDetection(det({}), [sub({ nextBillingDate: "2026-12-01" })]);
    expect(p.op).toBe("update");
    if (p.op === "update") expect(p.input.nextBillingDate).toBe("2027-01-01");
  });

  it("skips a receipt that is already reflected", () => {
    const p = planDetection(det({ date: "2026-11-01" }), [sub({ nextBillingDate: "2026-12-01" })]);
    expect(p.op).toBe("skip");
  });

  it("books a scheduled change on the existing subscription", () => {
    const p = planDetection(
      det({ kind: "scheduled-change", plan: "Pro", amount: 20, date: "2027-01-01" }),
      [sub({ nextBillingDate: "2027-01-01" })],
    );
    expect(p.op).toBe("update");
    if (p.op === "update") {
      expect(p.action).toBe("schedule");
      expect(p.input).toMatchObject({ plan: "Max 5x", pendingAction: "change", pendingPlan: "Pro", pendingPrice: 20, pendingEffectiveDate: "2027-01-01" });
    }
  });

  it("clears the booked change once a receipt shows it happened", () => {
    const booked = sub({ nextBillingDate: "2027-01-01", pendingAction: "change", pendingPlan: "Pro", pendingPrice: 20, pendingEffectiveDate: "2027-01-01" });
    const p = planDetection(det({ plan: "Pro", amount: 20, date: "2027-01-01" }), [booked]);
    expect(p.op).toBe("update");
    if (p.op === "update") {
      expect(p.action).toBe("downgrade");
      expect(p.input).toMatchObject({ plan: "Pro", price: 20, pendingAction: null, nextBillingDate: "2027-02-01" });
    }
  });

  it("turns a past cancellation into canceled and a future one into a booking", () => {
    const past = planDetection(det({ kind: "cancel", date: "2020-01-01" }), [sub({})]);
    expect(past.op === "update" && past.input.status).toBe("canceled");
    const future = planDetection(det({ kind: "cancel", date: "2099-01-01" }), [sub({})]);
    expect(future.op === "update" && future.input.pendingAction).toBe("cancel");
  });

  it("previews mails in order so a receipt then a booking both apply", () => {
    const out = previewPlans(
      [det({ mailId: "a" }), det({ mailId: "b", kind: "scheduled-change", plan: "Pro", amount: 20, date: "2027-01-01" })],
      [],
    );
    expect(out.map((c) => c.plan.op)).toEqual(["create", "update"]);
  });
});

describe("imapDate", () => {
  it("formats IMAP SINCE dates", () => {
    expect(imapDate(new Date(2025, 11, 16))).toBe("16-Dec-2025");
  });
});
