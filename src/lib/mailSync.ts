// Mail -> subscriptions. `planDetection` decides what a detection means for the
// current data (pure, tested); `syncMail` fetches, parses and applies.

import { invoke } from "@tauri-apps/api/core";
import { CATALOG, SHARED_BILLER_SENDERS, findService } from "./catalog";
import { addMonths, cycleMonths, todayISO } from "./dates";
import { parseMails, type Detection, type MailItem } from "./mailParser";
import { IS_DESKTOP } from "./platform";
import {
  clearPending,
  createSubscription,
  handledMailIds,
  listSubscriptions,
  loadSettings,
  markMailHandled,
  saveSettings,
  updateSubscription,
} from "./repo";
import type { ChangeAction, Subscription, SubscriptionInput } from "./types";

export type Plan =
  | { op: "create"; input: SubscriptionInput; summary: string }
  | { op: "update"; id: number; input: SubscriptionInput; action: ChangeAction; note: string; summary: string }
  | { op: "skip"; summary: string };

const strip = (s: Subscription): SubscriptionInput => {
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = s;
  return rest;
};

function pickSub(subs: Subscription[], serviceId: string): Subscription | undefined {
  const same = subs.filter((s) => s.serviceId === serviceId);
  return same.find((s) => s.status === "active") ?? same[0];
}

export function planDetection(d: Detection, subs: Subscription[]): Plan {
  const svc = findService(d.serviceId);
  const sub = pickSub(subs, d.serviceId);
  const tag = `메일: ${d.subject}`;

  if (d.kind === "receipt") {
    const next = addMonths(d.date, cycleMonths(d.cycle));
    if (!sub) {
      const input: SubscriptionInput = {
        serviceId: d.serviceId,
        name: d.serviceName,
        plan: d.plan ?? "",
        price: d.amount ?? 0,
        currency: d.currency ?? "USD",
        billingCycle: d.cycle,
        nextBillingDate: next,
        status: "active",
        billingUrl: svc?.manageUrl ?? "",
        usageProvider: svc?.usageProvider ?? null,
        remindDaysBefore: 3,
        notes: "메일 영수증으로 자동 등록",
        pendingAction: null,
        pendingPlan: null,
        pendingPrice: null,
        pendingEffectiveDate: null,
      };
      return { op: "create", input, summary: `${d.serviceName} ${d.plan ?? ""} 새로 등록 (다음 결제 ${next})` };
    }
    // An older receipt than what we already know: nothing to do.
    if (sub.nextBillingDate && next <= sub.nextBillingDate && sub.status === "active") {
      return { op: "skip", summary: `${d.serviceName}: 이미 반영된 결제 (${d.date})` };
    }
    let input: SubscriptionInput = {
      ...strip(sub),
      plan: d.plan ?? sub.plan,
      price: d.amount ?? sub.price,
      currency: d.currency ?? sub.currency,
      billingCycle: d.cycle,
      nextBillingDate: next,
      status: "active",
    };
    // The receipt shows the booked change has happened.
    if (sub.pendingAction === "change" && sub.pendingEffectiveDate && d.date >= sub.pendingEffectiveDate) {
      input = clearPending(input);
    }
    const action: ChangeAction =
      sub.status === "canceled" ? "resubscribe" : input.price > sub.price ? "upgrade" : input.price < sub.price ? "downgrade" : "edit";
    return {
      op: "update",
      id: sub.id,
      input,
      action,
      note: `${tag} (${d.date} 결제)`,
      summary: `${d.serviceName}: ${d.date} 결제 반영, 다음 결제 ${next}`,
    };
  }

  if (!sub) return { op: "skip", summary: `${d.serviceName}: 등록된 구독이 없어 ${d.kind === "cancel" ? "해지" : "예약 변경"}를 건너뜀` };

  if (d.kind === "scheduled-change") {
    if (sub.pendingEffectiveDate === d.date && sub.pendingPrice === d.amount && sub.pendingPlan === (d.plan ?? sub.plan)) {
      return { op: "skip", summary: `${d.serviceName}: 이미 예약됨` };
    }
    const input: SubscriptionInput = {
      ...strip(sub),
      pendingAction: "change",
      pendingPlan: d.plan ?? sub.plan,
      pendingPrice: d.amount ?? sub.price,
      pendingEffectiveDate: d.date,
    };
    return {
      op: "update",
      id: sub.id,
      input,
      action: "schedule",
      note: `${tag}`,
      summary: `${d.serviceName}: ${d.date}부터 ${input.pendingPlan} ${input.pendingPrice?.toLocaleString()} ${d.currency ?? sub.currency}`,
    };
  }

  // cancel
  if (sub.status === "canceled") return { op: "skip", summary: `${d.serviceName}: 이미 해지됨` };
  const future = d.date > todayISO();
  const input: SubscriptionInput = future
    ? { ...strip(sub), pendingAction: "cancel", pendingPlan: null, pendingPrice: null, pendingEffectiveDate: d.date }
    : { ...clearPending(strip(sub)), status: "canceled" };
  return {
    op: "update",
    id: sub.id,
    input,
    action: future ? "schedule" : "cancel",
    note: tag,
    summary: future ? `${d.serviceName}: ${d.date}에 해지 예정` : `${d.serviceName}: 해지됨`,
  };
}

/** Sender patterns to search for in the mailbox. */
export function mailSenders(): string[] {
  const s = new Set<string>(SHARED_BILLER_SENDERS);
  for (const svc of CATALOG) svc.mail?.senders.forEach((x) => s.add(x));
  return [...s];
}

const IMAP_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function imapDate(d: Date): string {
  return `${d.getDate()}-${IMAP_MONTHS[d.getMonth()]}-${d.getFullYear()}`;
}

export async function fetchMail(host: string, username: string, sinceDays: number): Promise<MailItem[]> {
  if (!IS_DESKTOP) throw new Error("메일 연결은 데스크톱 앱에서만 지원합니다.");
  const since = new Date(Date.now() - sinceDays * 86_400_000);
  return invoke<MailItem[]>("mail_fetch", {
    query: { host, port: 993, username, senders: mailSenders(), since: imapDate(since) },
  });
}

export interface Candidate {
  detection: Detection;
  plan: Plan;
}

/** Fetch and parse; returns detections from mails not yet applied or dismissed, oldest first. */
export async function scanMail(sinceDays: number): Promise<Detection[]> {
  const settings = await loadSettings();
  if (!settings.mailUser) throw new Error("메일 주소를 먼저 설정하세요.");
  const mails = await fetchMail(settings.mailHost, settings.mailUser, sinceDays);
  const detections = parseMails(mails, await handledMailIds());
  await saveSettings({ ...settings, mailLastChecked: new Date().toISOString() });
  return detections;
}

/** Apply detections in order. Each one is planned against the latest data. */
export async function applyDetections(ds: Detection[]): Promise<string[]> {
  const done: string[] = [];
  for (const d of ds) {
    const plan = planDetection(d, await listSubscriptions());
    if (plan.op === "create") await createSubscription(plan.input);
    if (plan.op === "update") await updateSubscription(plan.id, plan.input, { action: plan.action, note: plan.note });
    await markMailHandled(d.mailId, d.subject, d.mailDate, "applied", d);
    if (plan.op !== "skip") done.push(plan.summary);
  }
  return done;
}

export async function dismissDetection(d: Detection): Promise<void> {
  await markMailHandled(d.mailId, d.subject, d.mailDate, "dismissed", d);
}

/** Preview what each detection would do, simulating them in order. */
export function previewPlans(ds: Detection[], subs: Subscription[]): Candidate[] {
  let working = subs.map((s) => ({ ...s }));
  let nextId = -1;
  return ds.map((d) => {
    const plan = planDetection(d, working);
    if (plan.op === "create") {
      working = [...working, { ...plan.input, id: nextId--, createdAt: "", updatedAt: "" }];
    } else if (plan.op === "update") {
      working = working.map((s) => (s.id === plan.id ? { ...s, ...plan.input } : s));
    }
    return { detection: d, plan };
  });
}

/**
 * Background check: fetch recent mail, auto-apply confident detections when
 * enabled, return the rest for review.
 */
export async function syncMail(sinceDays: number): Promise<{ applied: string[]; pending: Detection[] }> {
  const settings = await loadSettings();
  const found = await scanMail(sinceDays);
  if (!settings.mailAutoApply) return { applied: [], pending: found };
  const auto = found.filter((d) => d.confidence === "high");
  const applied = await applyDetections(auto);
  return { applied, pending: found.filter((d) => d.confidence !== "high") };
}
