import type { BillingCycle, UsageProvider } from "./catalog";

export type SubscriptionStatus = "active" | "canceled";
export type PendingAction = "change" | "cancel";

export interface Subscription {
  id: number;
  serviceId: string;
  name: string;
  plan: string;
  price: number;
  currency: string;
  billingCycle: BillingCycle;
  /** YYYY-MM-DD, or null for usage-based billing without a fixed date. */
  nextBillingDate: string | null;
  status: SubscriptionStatus;
  billingUrl: string;
  usageProvider: UsageProvider | null;
  remindDaysBefore: number;
  notes: string;
  /** A change booked to take effect on a future date (e.g. downgrade at period end). */
  pendingAction: PendingAction | null;
  pendingPlan: string | null;
  pendingPrice: number | null;
  /** YYYY-MM-DD the pending change takes effect (normally the next billing date). */
  pendingEffectiveDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export type SubscriptionInput = Omit<Subscription, "id" | "createdAt" | "updatedAt">;

export type ChangeAction =
  | "create"
  | "edit"
  | "upgrade"
  | "downgrade"
  | "cancel"
  | "resubscribe"
  | "schedule"
  | "unschedule"
  | "delete";

export interface ChangeRecord {
  id: number;
  subscriptionId: number;
  subscriptionName?: string;
  action: ChangeAction;
  fromPlan: string | null;
  toPlan: string | null;
  fromPrice: number | null;
  toPrice: number | null;
  currency: string | null;
  note: string;
  at: string;
}

export interface UsageDay {
  provider: UsageProvider;
  day: string;
  usd: number;
}

export interface Settings {
  /** Currency the dashboard totals are shown in. */
  baseCurrency: "KRW" | "USD";
  /** KRW per 1 USD, entered by the user. */
  usdToKrw: number;
  notificationsEnabled: boolean;
  /** IMAP account used to find receipts. The app password is in the OS keychain. */
  mailHost: string;
  mailUser: string;
  /** Apply confident detections without asking. */
  mailAutoApply: boolean;
  /** ISO time of the last successful mail check. */
  mailLastChecked: string;
}

export const DEFAULT_SETTINGS: Settings = {
  baseCurrency: "KRW",
  usdToKrw: 1400,
  notificationsEnabled: true,
  mailHost: "imap.gmail.com",
  mailUser: "",
  mailAutoApply: true,
  mailLastChecked: "",
};
