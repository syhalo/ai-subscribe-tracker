// Turns billing e-mails into structured detections. Pure functions only, so
// every rule can be covered by tests (see mailParser.test.ts).
//
// Supported shapes (Korean and English):
// - Receipts / renewals: ChatGPT ("ChatGPT Plus를 구독했습니다", "ChatGPT Plus Subscription ₩26364"),
//   Stripe receipts ("Your receipt from Anthropic", "Amount paid $100.00"),
//   Google Play ("Google Play 주문 영수증", "매월 ₩9,500").
// - Scheduled changes: "2026. 4. 8.부터 매월 ₩29000", "요금이 ₩9500/개월에서 ₩29000/개월(으)로 변경",
//   "will change to Pro on January 5, 2027", "2027년 1월 5일부터 Plus 요금제로 변경".
// - Cancellations: "구독이 취소되었습니다", "has been canceled", "will end on ...".
//
// To support a new mail format, add a case to the tests first, then a rule here.

import { CATALOG, SHARED_BILLER_SENDERS, type BillingCycle, type CatalogService } from "./catalog";
import { toISODate } from "./dates";

export interface MailItem {
  id: string;
  from: string;
  subject: string;
  /** RFC 3339 */
  date: string;
  text: string;
}

export type DetectionKind = "receipt" | "scheduled-change" | "cancel";

export interface Detection {
  mailId: string;
  subject: string;
  mailDate: string; // YYYY-MM-DD (local)
  kind: DetectionKind;
  serviceId: string;
  serviceName: string;
  plan: string | null;
  amount: number | null;
  currency: string | null;
  cycle: BillingCycle;
  /** receipt: date paid; scheduled-change / cancel: date it takes effect. */
  date: string;
  /** scheduled-change only */
  fromAmount: number | null;
  /** High = safe to apply without asking. */
  confidence: "high" | "low";
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const DATE_PATTERNS: { re: RegExp; parse: (m: RegExpMatchArray) => string | null }[] = [
  // 2026-03-08
  { re: /(\d{4})-(\d{2})-(\d{2})/, parse: (m) => ymd(+m[1], +m[2], +m[3]) },
  // 2026년 4월 8일
  { re: /(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일/, parse: (m) => ymd(+m[1], +m[2], +m[3]) },
  // 2026. 4. 8.
  { re: /(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.?/, parse: (m) => ymd(+m[1], +m[2], +m[3]) },
  // Jul 15, 2026 / January 5, 2027
  {
    re: /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/i,
    parse: (m) => ymd(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2]),
  },
  // 15 July 2026
  {
    re: /\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s+(\d{4})/i,
    parse: (m) => ymd(+m[3], MONTHS[m[2].slice(0, 3).toLowerCase()], +m[1]),
  },
];

const DATE_SOURCE = DATE_PATTERNS.map((p) => p.re.source).join("|");

function ymd(y: number, m: number, d: number): string | null {
  if (!y || !m || !d || m > 12 || d > 31) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function parseDate(s: string): string | null {
  let best: { index: number; value: string } | null = null;
  for (const p of DATE_PATTERNS) {
    const m = s.match(p.re);
    if (m && m.index !== undefined) {
      const v = p.parse(m);
      if (v && (!best || m.index < best.index)) best = { index: m.index, value: v };
    }
  }
  return best?.value ?? null;
}

const MONEY_RE = /(US\$|\$|₩|KRW\s?|USD\s?|€|EUR\s?)\s?([\d,]+(?:\.\d{1,2})?)|([\d,]+(?:\.\d{1,2})?)\s?(원|USD|KRW)/;

export function parseMoney(s: string): { amount: number; currency: string } | null {
  const m = s.match(MONEY_RE);
  if (!m) return null;
  const sym = (m[1] ?? m[4] ?? "").trim();
  const amount = Number((m[2] ?? m[3]).replace(/,/g, ""));
  if (!Number.isFinite(amount)) return null;
  const currency = sym === "₩" || sym === "원" || sym === "KRW" ? "KRW" : sym === "€" || sym === "EUR" ? "EUR" : "USD";
  return { amount, currency };
}

function allMoney(s: string): { amount: number; currency: string; index: number }[] {
  const re = new RegExp(MONEY_RE.source, "g");
  const out: { amount: number; currency: string; index: number }[] = [];
  for (const m of s.matchAll(re)) {
    const p = parseMoney(m[0]);
    if (p) out.push({ ...p, index: m.index ?? 0 });
  }
  return out;
}

const norm = (s: string) => s.replace(/ /g, " ").replace(/[ \t\r\f\v]+/g, " ");
const flat = (s: string) => norm(s).replace(/\s*\n\s*/g, " ");
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "Pro (yearly)" -> "Pro" */
const basePlanName = (name: string) => name.replace(/\s*\(.*?\)\s*/g, "").trim();

function planRegex(plan: string): RegExp {
  const parts = basePlanName(plan).split(/\s+/).map(escapeRe);
  return new RegExp(`(?<![\\w])${parts.join("[\\s()\\-]*")}(?![\\w])`, "i");
}

/** Best catalog plan mentioned in `text` for a service. Longer, service-prefixed names win. */
export function findPlan(service: CatalogService, text: string): string | null {
  const plans = [...new Set(service.plans.map((p) => basePlanName(p.name)))]
    .filter((p) => p && !/pay as you go/i.test(p))
    .sort((a, b) => b.length - a.length);
  const svcNames = [service.name, service.name.split(" ")[0]].map(escapeRe);
  for (const plan of plans) {
    const pr = planRegex(plan).source;
    if (new RegExp(`(?:${svcNames.join("|")})\\s*${pr}`, "i").test(text)) return plan;
  }
  for (const plan of plans) {
    const pr = planRegex(plan).source;
    if (new RegExp(`${pr}\\s*(?:plan|요금제|플랜|subscription|구독)`, "i").test(text)) return plan;
  }
  for (const plan of plans) {
    if (plan.length >= 6 && planRegex(plan).test(text)) return plan;
  }
  return null;
}

/** Which catalog service sent this mail, or null. */
export function matchService(mail: MailItem): CatalogService | null {
  const from = mail.from.toLowerCase();
  const body = `${mail.subject}\n${mail.text}`;
  const shared = SHARED_BILLER_SENDERS.some((s) => from.includes(s));
  let best: { svc: CatalogService; score: number } | null = null;
  for (const svc of CATALOG) {
    if (!svc.mail) continue;
    const bySender = svc.mail.senders.some((s) => from.includes(s.toLowerCase()));
    if (!bySender && !shared) continue;
    const kw = svc.mail.keywords.filter((k) => body.toLowerCase().includes(k.toLowerCase())).length;
    if (!bySender && kw === 0) continue;
    const score = (bySender ? 1 : 0) + kw + (findPlan(svc, flat(body)) ? 2 : 0);
    if (!best || score > best.score) best = { svc, score };
  }
  return best?.svc ?? null;
}

const BILLING_SIGNAL =
  /(receipt|영수증|주문 번호|order (number|id)|invoice|payment|결제|청구|구독했습니다|subscribed|renew|갱신|amount paid|합계|총 금액|total)/i;
const NOT_BILLING = /(promotional|free credit|credits? (has been |have been )?added|크레딧이 추가|webinar|newsletter)/i;
const CANCEL_SIGNAL = /(취소되었습니다|구독이 취소|해지되었습니다|has been cancell?ed|subscription (is |was )?cancell?ed|will (end|expire) on|만료 예정)/i;
const CHANGE_SIGNAL = /(변경 예정|변경됩니다|변경되는|로 변경|will (change|switch|move|be downgraded|be upgraded)|scheduled (to change|change)|downgrad|다운그레이드|부터 매월|starting on)/i;

function cycleOf(text: string): BillingCycle {
  return /(매년|연간|yearly|annual|\/\s?yr|per year|every year)/i.test(text) ? "yearly" : "monthly";
}

function labeledDate(text: string, labels: RegExp): string | null {
  const re = new RegExp(`${labels.source}\\s*[:：]?\\s*(${DATE_SOURCE})`, "i");
  const m = text.match(re);
  return m ? parseDate(m[0]) : null;
}

function totalAmount(text: string): { amount: number; currency: string } | null {
  const labeled = text.match(
    new RegExp(`(?:총 금액|합계|amount paid|amount charged|total(?: paid| due)?|결제 금액)\\s*[:：]?\\s*(?:매월\\s*)?(${MONEY_RE.source})`, "i"),
  );
  if (labeled) return parseMoney(labeled[1]);
  const all = allMoney(text).filter((m) => m.amount > 0);
  return all[0] ?? null;
}

function detectScheduled(text: string, svc: CatalogService) {
  // Google Play: "2026년 4월 8일에 요금이 ₩9500/개월에서 ₩29000/개월(으)로 변경"
  let m = text.match(new RegExp(`(${DATE_SOURCE})에 요금이 (${MONEY_RE.source})\\S*에서 (${MONEY_RE.source})`));
  if (m) {
    const [from, to] = allMoney(m[0]);
    return { date: parseDate(m[0]), from: from?.amount ?? null, to: to ?? null, plan: findPlan(svc, text) };
  }
  // Google Play: "2026. 4. 8.부터 매월 ₩29000"
  m = text.match(new RegExp(`(${DATE_SOURCE})\\s*부터\\s*매(?:월|년)\\s*(${MONEY_RE.source})`));
  if (m) {
    const money = allMoney(m[0]);
    return { date: parseDate(m[0]), from: null, to: money[money.length - 1] ?? null, plan: findPlan(svc, text) };
  }
  // English: "will change to Pro on January 5, 2027" / "downgraded to Plus, effective January 5, 2027"
  m = text.match(
    new RegExp(
      `(?:change|switch|move|downgraded?|upgraded?)\\s+to\\s+(?:the\\s+)?(.{1,40}?)\\s*(?:plan)?\\s*(?:,\\s*)?(?:on|at|starting(?: on)?|effective|beginning)\\s+(${DATE_SOURCE})`,
      "i",
    ),
  );
  if (m) {
    const plan = findPlan(svc, m[1]) ?? findPlan(svc, `${svc.name} ${m[1]}`);
    return { date: parseDate(m[0]), from: null, to: parseMoney(m[0]), plan };
  }
  // Korean: "2027년 1월 5일부터 Plus 요금제로 변경"
  m = text.match(new RegExp(`(${DATE_SOURCE})\\s*(?:부터|에)\\s*(.{1,40}?)(?:요금제|플랜|구독)?\\s*\\(?으?\\)?로 변경`));
  if (m) {
    const date = parseDate(m[0]);
    const rest = m[0].replace(new RegExp(DATE_SOURCE), "");
    return { date, from: null, to: parseMoney(rest), plan: findPlan(svc, rest) };
  }
  return null;
}

function localDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? toISODate(new Date()) : toISODate(d);
}

const RECEIPT_STRONG = /(receipt|영수증|주문 번호|order number|amount paid|총 금액|합계|invoice)/i;

/** One mail can carry a receipt and a scheduled change (e.g. intro price, then a higher price). */
export function parseMail(mail: MailItem): Detection[] {
  const svc = matchService(mail);
  if (!svc) return [];
  const text = flat(`${mail.subject}\n${mail.text}`);
  const mailDate = localDate(mail.date);
  const base = {
    mailId: mail.id,
    subject: mail.subject,
    mailDate,
    serviceId: svc.id,
    serviceName: svc.name,
    cycle: cycleOf(text),
    fromAmount: null,
  };

  if (NOT_BILLING.test(text) && !CANCEL_SIGNAL.test(text)) return [];
  const out: Detection[] = [];

  if (CANCEL_SIGNAL.test(text)) {
    const end = text.match(new RegExp(`(?:will (?:end|expire) on|until|까지|만료)\\s*(${DATE_SOURCE})`, "i"));
    const date = (end && parseDate(end[0])) ?? mailDate;
    return [
      {
        ...base,
        kind: "cancel",
        plan: findPlan(svc, text),
        amount: null,
        currency: null,
        date,
        confidence: "high",
      },
    ];
  }

  if (CHANGE_SIGNAL.test(text)) {
    const s = detectScheduled(text, svc);
    if (s?.date && s.date > mailDate) {
      const catalogPrice = s.plan ? svc.plans.find((p) => basePlanName(p.name) === s.plan) : undefined;
      const amount = s.to?.amount ?? catalogPrice?.price ?? null;
      const currency = s.to?.currency ?? catalogPrice?.currency ?? null;
      out.push({
        ...base,
        kind: "scheduled-change",
        plan: s.plan,
        amount,
        currency,
        date: s.date,
        fromAmount: s.from,
        confidence: s.to || s.plan ? "high" : "low",
      });
    }
  }

  const receiptExpected = out.length === 0 ? BILLING_SIGNAL.test(text) : RECEIPT_STRONG.test(text);
  if (!receiptExpected) return out;
  const money = totalAmount(text);
  if (!money) return out;
  const paid = labeledDate(text, /(?:주문 날짜|결제일|date paid|order date|paid on|billed on|invoice date)/) ?? mailDate;
  const plan = findPlan(svc, text);
  out.unshift({
    ...base,
    kind: "receipt",
    plan,
    amount: money.amount,
    currency: money.currency,
    date: paid,
    confidence: plan ? "high" : "low",
  });
  return out;
}

/** Parse many mails, oldest first, skipping ones already handled. */
export function parseMails(mails: MailItem[], handled: Set<string> = new Set()): Detection[] {
  return mails
    .filter((m) => !handled.has(m.id))
    .flatMap(parseMail)
    .sort((a, b) => a.mailDate.localeCompare(b.mailDate));
}
