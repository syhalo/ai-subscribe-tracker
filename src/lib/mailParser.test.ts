// Fixtures mirror real billing mails with personal data (order ids, card digits,
// account ids, addresses) replaced.
import { describe, expect, it } from "vitest";
import { parseDate, parseMail, parseMoney, type MailItem } from "./mailParser";

const mail = (from: string, subject: string, text: string, date = "2026-07-15T07:47:19Z"): MailItem => ({
  id: `${from}-${subject}`,
  from,
  subject,
  date,
  text,
});

describe("primitives", () => {
  it("parses dates in Korean and English formats", () => {
    expect(parseDate("주문 날짜: Jul\n15, 2026".replace("\n", " "))).toBe("2026-07-15");
    expect(parseDate("2026. 4. 8.부터")).toBe("2026-04-08");
    expect(parseDate("2027년 1월 5일에")).toBe("2027-01-05");
    expect(parseDate("Date paid December 1, 2026")).toBe("2026-12-01");
    expect(parseDate("on 5 January 2027")).toBe("2027-01-05");
  });
  it("parses money", () => {
    expect(parseMoney("₩26364")).toEqual({ amount: 26364, currency: "KRW" });
    expect(parseMoney("매월 ₩9,500")).toEqual({ amount: 9500, currency: "KRW" });
    expect(parseMoney("$100.00")).toEqual({ amount: 100, currency: "USD" });
    expect(parseMoney("29,000원")).toEqual({ amount: 29000, currency: "KRW" });
  });
});

describe("ChatGPT (OpenAI, Korean)", () => {
  const text = `계정 관리: https://chatgpt.com/account/manage
ChatGPT Plus를 구독했습니다.
구독이 monthly. 자동 갱신됩니다. 언제든지 취소하실 수 있습니다.
주문 번호: sub_XXXX 주문 날짜: Jul
15, 2026 플랜
금액
ChatGPT Plus Subscription ₩26364 세금: ₩0
총 금액: ₩26364 결제 방법 Mastercard-0000`;
  it("reads a subscription receipt", () => {
    const [d] = parseMail(mail("noreply@tm.openai.com", "ChatGPT - 새로 이용하시는 플랜", text));
    expect(d).toMatchObject({
      kind: "receipt",
      serviceId: "chatgpt",
      plan: "Plus",
      amount: 26364,
      currency: "KRW",
      cycle: "monthly",
      date: "2026-07-15",
      confidence: "high",
    });
  });
  it("ignores promotional credit mails from the same sender", () => {
    const promo = "$100 in promotional API credits has been added to your organization.";
    expect(parseMail(mail("noreply@tm.openai.com", "You've received more API credits", promo))).toEqual([]);
  });
});

describe("Google Play (Gemini / Google AI Pro)", () => {
  it("reads a renewal receipt", () => {
    const text = `Google Play를 통한 Google Digital Inc. 구독이 갱신되어 요금이 청구되었습니다.
주문 번호: SOP.0000 주문 날짜: 2026. 3. 8. AM 9시 53분 51초 GMT+9
상품 가격
Google AI Pro (2 TB) (Google One) (개발자: Google LLC) 매월 ₩9,500
자동 갱신되는 정기 결제
합계: 매월 ₩9,500`;
    const [d] = parseMail(mail("googleplay-noreply@google.com", "Google Play 주문 영수증(2026. 3. 8.)", text, "2026-03-08T00:53:54Z"));
    expect(d).toMatchObject({ kind: "receipt", serviceId: "gemini", plan: "Google AI Pro", amount: 9500, currency: "KRW", date: "2026-03-08" });
  });

  it("reads an intro-price receipt that also schedules the regular price", () => {
    const text = `Google Play에서 Google Digital Inc.의 정기 결제 요금제를 구매하셨습니다.
취소하시기 전까지 3개월 동안 매월 ₩9500, 2026. 4. 8.부터 매월 ₩29000의 요금이 자동 청구됩니다.
주문 번호: SOP.0000 주문 날짜: 2026. 1. 8.
Google AI Pro (2 TB) (Google One) 매월 ₩9,500
합계: 매월 ₩9,500`;
    const ds = parseMail(mail("googleplay-noreply@google.com", "Google Play 주문 영수증(2026. 1. 8.)", text, "2026-01-08T00:53:57Z"));
    expect(ds.map((d) => d.kind)).toEqual(["receipt", "scheduled-change"]);
    expect(ds[0]).toMatchObject({ amount: 9500, date: "2026-01-08" });
    expect(ds[1]).toMatchObject({ amount: 29000, currency: "KRW", date: "2026-04-08", plan: "Google AI Pro" });
  });

  it("reads a price change notice", () => {
    const text = `Google One 정기 구독(Google AI Pro (2 TB))을 활성 상태로 유지하려면 2026년 4월 8일에 요금이 ₩9500/개월에서 ₩29000/개월(으)로 변경되는 데 동의하셔야 합니다.`;
    const [d] = parseMail(mail("googleplay-noreply@google.com", "Google One 구독을 유지하기 위해서 예정된 가격 변경에 동의해주세요", text, "2026-03-09T00:53:55Z"));
    expect(d).toMatchObject({ kind: "scheduled-change", serviceId: "gemini", amount: 29000, fromAmount: 9500, date: "2026-04-08" });
  });

  it("reads a cancellation", () => {
    const text = "기한 내 결제 일정상의 변동 가격에 동의하지 않으셔서 Google Play에서 Google Digital Inc.의 Google One 정기 구독이 취소되었습니다. Google AI Pro";
    const [d] = parseMail(mail("googleplay-noreply@google.com", "Google One 구독이 취소되었습니다.", text, "2026-04-08T00:53:53Z"));
    expect(d).toMatchObject({ kind: "cancel", serviceId: "gemini", date: "2026-04-08" });
  });
});

describe("Stripe receipts (Claude, Cursor)", () => {
  it("reads a Claude Max receipt", () => {
    const text = `Receipt from Anthropic, PBC
Amount paid $100.00
Date paid December 1, 2026
Payment method Visa - 0000
Receipt #0000-0000
Claude Max 5x Qty 1 $100.00
Total $100.00
Amount paid $100.00`;
    const [d] = parseMail(mail("invoice+statements@mail.anthropic.com", "Your receipt from Anthropic, PBC #0000-0000", text, "2026-12-01T10:00:00Z"));
    expect(d).toMatchObject({ kind: "receipt", serviceId: "claude", plan: "Max 5x", amount: 100, currency: "USD", date: "2026-12-01" });
  });

  it("matches a service through a shared biller", () => {
    const text = "Your receipt from Cursor\nAmount paid $20.00\nDate paid November 3, 2026\nCursor Pro (Nov 3 – Dec 3, 2026) $20.00";
    const [d] = parseMail(mail("receipts+acct_x@stripe.com", "Your receipt from Cursor #1234", text, "2026-11-03T00:00:00Z"));
    expect(d).toMatchObject({ serviceId: "cursor", plan: "Pro", amount: 20, date: "2026-11-03" });
  });
});

describe("scheduled plan changes", () => {
  it("English: downgrade at period end", () => {
    const text = "Your Claude subscription will change to Pro on January 5, 2027. You keep Max until then.";
    const [d] = parseMail(mail("no-reply@email.claude.com", "Your plan change is scheduled", text, "2026-12-10T00:00:00Z"));
    expect(d).toMatchObject({ kind: "scheduled-change", serviceId: "claude", plan: "Pro", amount: 20, currency: "USD", date: "2027-01-05" });
  });
  it("Korean: 다음 결제일부터 요금제 변경", () => {
    const text = "ChatGPT 구독이 2027년 1월 5일부터 Plus 요금제로 변경될 예정입니다. 그 전까지는 Pro를 계속 이용할 수 있습니다.";
    const [d] = parseMail(mail("noreply@tm.openai.com", "ChatGPT 플랜 변경 예정", text, "2026-12-10T00:00:00Z"));
    expect(d).toMatchObject({ kind: "scheduled-change", serviceId: "chatgpt", plan: "Plus", date: "2027-01-05" });
  });
  it("ignores marketing mail without billing signals", () => {
    const text = "Your Max plan now includes Fable 5. Try it in Claude Code today.";
    expect(parseMail(mail("no-reply@email.claude.com", "Fable 5 is now part of your plan", text))).toEqual([]);
  });
});
