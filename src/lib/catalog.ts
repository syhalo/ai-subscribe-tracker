// Service catalog: known AI services, their common plans and billing pages.
//
// HOW TO ADD A SERVICE: append an entry to CATALOG. Prices are reference values
// (USD, list price at the time of writing) used only to pre-fill the form;
// users always confirm or edit the actual amount. URLs change often, so every
// subscription stores its own billing_url and users can override it.

export type BillingCycle = "monthly" | "yearly" | "usage";
export type UsageProvider = "openai" | "anthropic";

export interface CatalogPlan {
  name: string;
  price: number;
  currency: string;
  cycle: BillingCycle;
}

export interface CatalogService {
  id: string;
  name: string;
  vendor: string;
  /** Page where the user upgrades, downgrades, cancels or resubscribes. */
  manageUrl: string;
  /** Public pricing page, used for "compare plans". */
  pricingUrl?: string;
  plans: CatalogPlan[];
  /** Set when the service exposes a cost API this app can read. */
  usageProvider?: UsageProvider;
  /** How to recognize this service's billing e-mails (see mailParser.ts). */
  mail?: {
    /** Substrings of the From address that belong to this service. */
    senders: string[];
    /** Words that identify the service in mail sent by a shared biller (Stripe, App Store, Google Play). */
    keywords: string[];
  };
}

/** Billers that send receipts on behalf of many services. */
export const SHARED_BILLER_SENDERS = ["stripe.com", "email.apple.com", "googleplay-noreply@google.com"];

const usd = (name: string, price: number, cycle: BillingCycle = "monthly"): CatalogPlan => ({
  name,
  price,
  currency: "USD",
  cycle,
});

export const CATALOG: CatalogService[] = [
  {
    id: "chatgpt",
    name: "ChatGPT",
    vendor: "OpenAI",
    manageUrl: "https://chatgpt.com/#settings/Account",
    pricingUrl: "https://chatgpt.com/pricing",
    plans: [usd("Plus", 20), usd("Pro", 200), usd("Business", 30)],
    mail: { senders: ["openai.com"], keywords: ["ChatGPT"] },
  },
  {
    id: "claude",
    name: "Claude",
    vendor: "Anthropic",
    manageUrl: "https://claude.ai/settings/billing",
    pricingUrl: "https://claude.com/pricing",
    plans: [usd("Pro", 20), usd("Pro (yearly)", 200, "yearly"), usd("Max 5x", 100), usd("Max 20x", 200)],
    mail: { senders: ["anthropic.com", "claude.com"], keywords: ["Claude Pro", "Claude Max", "Claude"] },
  },
  {
    id: "cursor",
    name: "Cursor",
    vendor: "Anysphere",
    manageUrl: "https://cursor.com/dashboard?tab=billing",
    pricingUrl: "https://cursor.com/pricing",
    plans: [usd("Pro", 20), usd("Pro+", 60), usd("Ultra", 200)],
    mail: { senders: ["cursor.com", "cursor.sh"], keywords: ["Cursor"] },
  },
  {
    id: "github-copilot",
    name: "GitHub Copilot",
    vendor: "GitHub",
    manageUrl: "https://github.com/settings/copilot",
    pricingUrl: "https://github.com/features/copilot/plans",
    plans: [usd("Pro", 10), usd("Pro (yearly)", 100, "yearly"), usd("Pro+", 39)],
    mail: { senders: ["github.com"], keywords: ["Copilot"] },
  },
  {
    id: "midjourney",
    name: "Midjourney",
    vendor: "Midjourney",
    manageUrl: "https://www.midjourney.com/account",
    pricingUrl: "https://docs.midjourney.com/hc/en-us/articles/27870484040333-Comparing-Midjourney-Plans",
    plans: [usd("Basic", 10), usd("Standard", 30), usd("Pro", 60), usd("Mega", 120)],
    mail: { senders: ["midjourney.com"], keywords: ["Midjourney"] },
  },
  {
    id: "gemini",
    name: "Google AI (Gemini)",
    vendor: "Google",
    manageUrl: "https://one.google.com/settings",
    pricingUrl: "https://one.google.com/about/plans",
    plans: [usd("Google AI Pro", 19.99), usd("Google AI Ultra", 249.99)],
    mail: { senders: ["googleone-noreply@google.com", "payments-noreply@google.com"], keywords: ["Google AI Pro", "Google AI Ultra", "Gemini"] },
  },
  {
    id: "perplexity",
    name: "Perplexity",
    vendor: "Perplexity",
    manageUrl: "https://www.perplexity.ai/settings/account",
    pricingUrl: "https://www.perplexity.ai/pro",
    plans: [usd("Pro", 20), usd("Max", 200)],
    mail: { senders: ["perplexity.ai"], keywords: ["Perplexity"] },
  },
  {
    id: "openai-api",
    name: "OpenAI API",
    vendor: "OpenAI",
    manageUrl: "https://platform.openai.com/settings/organization/billing/overview",
    plans: [usd("Pay as you go", 0, "usage")],
    mail: { senders: ["openai.com"], keywords: ["API usage", "OpenAI API", "API credit"] },
    usageProvider: "openai",
  },
  {
    id: "anthropic-api",
    name: "Claude API",
    vendor: "Anthropic",
    manageUrl: "https://platform.claude.com/settings/billing",
    plans: [usd("Pay as you go", 0, "usage")],
    mail: { senders: ["anthropic.com"], keywords: ["Claude API", "API credit", "Console"] },
    usageProvider: "anthropic",
  },
];

export const CUSTOM_SERVICE_ID = "custom";

export function findService(id: string): CatalogService | undefined {
  return CATALOG.find((s) => s.id === id);
}
