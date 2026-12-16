import type { BillingCycle, UsageProvider } from "./catalog";

export type SubscriptionStatus = "active" | "canceled";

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
}

export const DEFAULT_SETTINGS: Settings = {
  baseCurrency: "KRW",
  usdToKrw: 1400,
  notificationsEnabled: true,
};
