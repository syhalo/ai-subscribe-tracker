// Data access. All reads/writes of the local database go through here.

import { getDb, type Row } from "./db";
import type { UsageProvider } from "./catalog";
import {
  DEFAULT_SETTINGS,
  type ChangeAction,
  type ChangeRecord,
  type Settings,
  type Subscription,
  type SubscriptionInput,
  type UsageDay,
} from "./types";

const now = () => new Date().toISOString();

function toSub(r: Row): Subscription {
  return {
    id: Number(r.id),
    serviceId: String(r.service_id),
    name: String(r.name),
    plan: String(r.plan ?? ""),
    price: Number(r.price ?? 0),
    currency: String(r.currency ?? "USD"),
    billingCycle: r.billing_cycle as Subscription["billingCycle"],
    nextBillingDate: (r.next_billing_date as string | null) ?? null,
    status: r.status as Subscription["status"],
    billingUrl: String(r.billing_url ?? ""),
    usageProvider: (r.usage_provider as UsageProvider | null) ?? null,
    remindDaysBefore: Number(r.remind_days_before ?? 3),
    notes: String(r.notes ?? ""),
    pendingAction: (r.pending_action as Subscription["pendingAction"]) ?? null,
    pendingPlan: (r.pending_plan as string | null) ?? null,
    pendingPrice: r.pending_price == null ? null : Number(r.pending_price),
    pendingEffectiveDate: (r.pending_effective_date as string | null) ?? null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export async function listSubscriptions(): Promise<Subscription[]> {
  const db = await getDb();
  const rows = await db.select(
    "SELECT * FROM subscriptions ORDER BY status = 'active' DESC, name COLLATE NOCASE",
  );
  return rows.map(toSub);
}

export async function getSubscription(id: number): Promise<Subscription | null> {
  const db = await getDb();
  const rows = await db.select("SELECT * FROM subscriptions WHERE id = $1", [id]);
  return rows[0] ? toSub(rows[0]) : null;
}

export async function createSubscription(input: SubscriptionInput): Promise<number> {
  const db = await getDb();
  const t = now();
  const r = await db.execute(
    `INSERT INTO subscriptions
      (service_id, name, plan, price, currency, billing_cycle, next_billing_date, status,
       billing_url, usage_provider, remind_days_before, notes, created_at, updated_at,
       pending_action, pending_plan, pending_price, pending_effective_date)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
    [
      input.serviceId,
      input.name,
      input.plan,
      input.price,
      input.currency,
      input.billingCycle,
      input.nextBillingDate,
      input.status,
      input.billingUrl,
      input.usageProvider,
      input.remindDaysBefore,
      input.notes,
      t,
      t,
      input.pendingAction,
      input.pendingPlan,
      input.pendingPrice,
      input.pendingEffectiveDate,
    ],
  );
  const id = Number(r.lastInsertId);
  await addHistory({
    subscriptionId: id,
    action: "create",
    fromPlan: null,
    toPlan: input.plan,
    fromPrice: null,
    toPrice: input.price,
    currency: input.currency,
    note: "",
  });
  return id;
}

export async function updateSubscription(
  id: number,
  input: SubscriptionInput,
  history?: { action: ChangeAction; note?: string },
): Promise<void> {
  const before = await getSubscription(id);
  if (!before) throw new Error(`subscription ${id} not found`);
  const db = await getDb();
  await db.execute(
    `UPDATE subscriptions SET
       service_id=$1, name=$2, plan=$3, price=$4, currency=$5, billing_cycle=$6,
       next_billing_date=$7, status=$8, billing_url=$9, usage_provider=$10,
       remind_days_before=$11, notes=$12, updated_at=$13,
       pending_action=$15, pending_plan=$16, pending_price=$17, pending_effective_date=$18
     WHERE id=$14`,
    [
      input.serviceId,
      input.name,
      input.plan,
      input.price,
      input.currency,
      input.billingCycle,
      input.nextBillingDate,
      input.status,
      input.billingUrl,
      input.usageProvider,
      input.remindDaysBefore,
      input.notes,
      now(),
      id,
      input.pendingAction,
      input.pendingPlan,
      input.pendingPrice,
      input.pendingEffectiveDate,
    ],
  );
  const scheduled = history?.action === "schedule";
  await addHistory({
    subscriptionId: id,
    action: history?.action ?? "edit",
    fromPlan: before.plan,
    toPlan: scheduled ? (input.pendingAction === "cancel" ? "해지" : input.pendingPlan) : input.plan,
    fromPrice: before.price,
    toPrice: scheduled ? input.pendingPrice : input.price,
    currency: input.currency,
    note: history?.note ?? "",
  });
}

export async function deleteSubscription(id: number): Promise<void> {
  const before = await getSubscription(id);
  const db = await getDb();
  await db.execute("DELETE FROM subscriptions WHERE id = $1", [id]);
  await db.execute("DELETE FROM reminders_sent WHERE subscription_id = $1", [id]);
  if (before) {
    await addHistory({
      subscriptionId: id,
      action: "delete",
      fromPlan: before.plan,
      toPlan: null,
      fromPrice: before.price,
      toPrice: null,
      currency: before.currency,
      note: before.name,
    });
  }
}

async function addHistory(h: Omit<ChangeRecord, "id" | "at">): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO change_history
       (subscription_id, action, from_plan, to_plan, from_price, to_price, currency, note, at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [h.subscriptionId, h.action, h.fromPlan, h.toPlan, h.fromPrice, h.toPrice, h.currency, h.note, now()],
  );
}

export async function listHistory(limit = 200): Promise<ChangeRecord[]> {
  const db = await getDb();
  const rows = await db.select(
    `SELECT h.*, s.name AS subscription_name
       FROM change_history h LEFT JOIN subscriptions s ON s.id = h.subscription_id
      ORDER BY h.at DESC, h.id DESC LIMIT $1`,
    [limit],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    subscriptionId: Number(r.subscription_id),
    subscriptionName: (r.subscription_name as string | null) ?? undefined,
    action: r.action as ChangeAction,
    fromPlan: (r.from_plan as string | null) ?? null,
    toPlan: (r.to_plan as string | null) ?? null,
    fromPrice: r.from_price == null ? null : Number(r.from_price),
    toPrice: r.to_price == null ? null : Number(r.to_price),
    currency: (r.currency as string | null) ?? null,
    note: String(r.note ?? ""),
    at: String(r.at),
  }));
}

/**
 * Apply scheduled changes whose effective date has arrived. Called on app
 * start; returns how many subscriptions changed.
 */
export async function applyDuePendingChanges(today: string): Promise<number> {
  const subs = await listSubscriptions();
  let n = 0;
  for (const s of subs) {
    if (!s.pendingAction || !s.pendingEffectiveDate || s.pendingEffectiveDate > today) continue;
    const next = clearPending({ ...s });
    let action: ChangeAction;
    if (s.pendingAction === "cancel") {
      next.status = "canceled";
      action = "cancel";
    } else {
      next.plan = s.pendingPlan ?? s.plan;
      next.price = s.pendingPrice ?? s.price;
      action = next.price < s.price ? "downgrade" : "upgrade";
    }
    await updateSubscription(s.id, next, { action, note: `예약 변경 적용 (${s.pendingEffectiveDate})` });
    n++;
  }
  return n;
}

export function clearPending<T extends SubscriptionInput>(s: T): T {
  return { ...s, pendingAction: null, pendingPlan: null, pendingPrice: null, pendingEffectiveDate: null };
}

// ---- mail imports ----

export async function handledMailIds(): Promise<Set<string>> {
  const db = await getDb();
  const rows = await db.select<{ mail_id: string }>("SELECT mail_id FROM mail_imports");
  return new Set(rows.map((r) => r.mail_id));
}

export async function markMailHandled(
  mailId: string,
  subject: string,
  receivedAt: string,
  status: "applied" | "dismissed",
  detection: unknown,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO mail_imports (mail_id, subject, received_at, status, detection, handled_at)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT(mail_id) DO UPDATE SET status = excluded.status, handled_at = excluded.handled_at`,
    [mailId, subject, receivedAt, status, JSON.stringify(detection), now()],
  );
}

// ---- usage ----

export async function saveUsage(days: UsageDay[]): Promise<void> {
  const db = await getDb();
  const t = now();
  for (const d of days) {
    await db.execute(
      `INSERT INTO usage_daily (provider, day, usd, fetched_at) VALUES ($1,$2,$3,$4)
       ON CONFLICT(provider, day) DO UPDATE SET usd = excluded.usd, fetched_at = excluded.fetched_at`,
      [d.provider, d.day, d.usd, t],
    );
  }
}

export async function listUsage(fromDay: string): Promise<UsageDay[]> {
  const db = await getDb();
  const rows = await db.select(
    "SELECT provider, day, usd FROM usage_daily WHERE day >= $1 ORDER BY day",
    [fromDay],
  );
  return rows.map((r) => ({ provider: r.provider as UsageProvider, day: String(r.day), usd: Number(r.usd) }));
}

// ---- reminders ----

export async function wasReminded(subscriptionId: number, billingDate: string): Promise<boolean> {
  const db = await getDb();
  const rows = await db.select(
    "SELECT 1 FROM reminders_sent WHERE subscription_id = $1 AND billing_date = $2",
    [subscriptionId, billingDate],
  );
  return rows.length > 0;
}

export async function markReminded(subscriptionId: number, billingDate: string): Promise<void> {
  const db = await getDb();
  await db.execute(
    "INSERT OR IGNORE INTO reminders_sent (subscription_id, billing_date, sent_at) VALUES ($1,$2,$3)",
    [subscriptionId, billingDate, now()],
  );
}

// ---- settings ----

export async function loadSettings(): Promise<Settings> {
  const db = await getDb();
  const rows = await db.select<{ key: string; value: string }>("SELECT key, value FROM settings");
  const s: Settings = { ...DEFAULT_SETTINGS };
  for (const { key, value } of rows) {
    if (key === "baseCurrency" && (value === "KRW" || value === "USD")) s.baseCurrency = value;
    if (key === "usdToKrw" && Number(value) > 0) s.usdToKrw = Number(value);
    if (key === "notificationsEnabled") s.notificationsEnabled = value === "1";
    if (key === "mailHost" && value) s.mailHost = value;
    if (key === "mailUser") s.mailUser = value;
    if (key === "mailAutoApply") s.mailAutoApply = value === "1";
    if (key === "mailLastChecked") s.mailLastChecked = value;
  }
  return s;
}

export async function saveSettings(s: Settings): Promise<void> {
  const db = await getDb();
  const entries: [string, string][] = [
    ["baseCurrency", s.baseCurrency],
    ["usdToKrw", String(s.usdToKrw)],
    ["notificationsEnabled", s.notificationsEnabled ? "1" : "0"],
    ["mailHost", s.mailHost],
    ["mailUser", s.mailUser],
    ["mailAutoApply", s.mailAutoApply ? "1" : "0"],
    ["mailLastChecked", s.mailLastChecked],
  ];
  for (const [k, v] of entries) {
    await db.execute(
      "INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [k, v],
    );
  }
}

// ---- backup ----

export async function exportAll(): Promise<string> {
  const db = await getDb();
  const [subscriptions, history, usage, settings, mailImports] = await Promise.all([
    db.select("SELECT * FROM subscriptions"),
    db.select("SELECT * FROM change_history"),
    db.select("SELECT * FROM usage_daily"),
    db.select("SELECT * FROM settings"),
    db.select("SELECT mail_id, subject, received_at, status, handled_at FROM mail_imports"),
  ]);
  return JSON.stringify(
    { app: "ai-subscribe-tracker", version: 2, exportedAt: now(), subscriptions, history, usage, settings, mailImports },
    null,
    2,
  );
}
