import { useMemo, useState } from "react";
import { CATALOG, CUSTOM_SERVICE_ID, findService, type BillingCycle } from "../lib/catalog";
import { todayISO } from "../lib/dates";
import type { Subscription, SubscriptionInput } from "../lib/types";

interface Props {
  initial?: Subscription;
  onSubmit: (input: SubscriptionInput) => Promise<void>;
  onCancel: () => void;
}

const CYCLES: { value: BillingCycle; label: string }[] = [
  { value: "monthly", label: "월간" },
  { value: "yearly", label: "연간" },
  { value: "usage", label: "사용량 과금 (API)" },
];

function blank(): SubscriptionInput {
  return {
    serviceId: CATALOG[0].id,
    name: CATALOG[0].name,
    plan: CATALOG[0].plans[0].name,
    price: CATALOG[0].plans[0].price,
    currency: "USD",
    billingCycle: "monthly",
    nextBillingDate: todayISO(),
    status: "active",
    billingUrl: CATALOG[0].manageUrl,
    usageProvider: null,
    remindDaysBefore: 3,
    notes: "",
    pendingAction: null,
    pendingPlan: null,
    pendingPrice: null,
    pendingEffectiveDate: null,
  };
}

export function SubscriptionForm({ initial, onSubmit, onCancel }: Props) {
  const [v, setV] = useState<SubscriptionInput>(() => (initial ? { ...initial } : blank()));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const service = useMemo(() => findService(v.serviceId), [v.serviceId]);
  const set = <K extends keyof SubscriptionInput>(k: K, val: SubscriptionInput[K]) =>
    setV((p) => ({ ...p, [k]: val }));

  function pickService(id: string) {
    const s = findService(id);
    if (!s) {
      setV((p) => ({ ...p, serviceId: CUSTOM_SERVICE_ID, name: "", plan: "", billingUrl: "", usageProvider: null }));
      return;
    }
    const plan = s.plans[0];
    setV((p) => ({
      ...p,
      serviceId: s.id,
      name: s.name,
      plan: plan.name,
      price: plan.price,
      currency: plan.currency,
      billingCycle: plan.cycle,
      billingUrl: s.manageUrl,
      usageProvider: s.usageProvider ?? null,
      nextBillingDate: plan.cycle === "usage" ? null : p.nextBillingDate ?? todayISO(),
    }));
  }

  function pickPlan(name: string) {
    const plan = service?.plans.find((p) => p.name === name);
    if (!plan) return set("plan", name);
    setV((p) => ({ ...p, plan: plan.name, price: plan.price, currency: plan.currency, billingCycle: plan.cycle }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!v.name.trim()) return setError("서비스 이름을 입력하세요.");
    if (v.billingCycle !== "usage" && !v.nextBillingDate) return setError("다음 결제일을 입력하세요.");
    setSaving(true);
    setError(null);
    try {
      await onSubmit({ ...v, name: v.name.trim(), plan: v.plan.trim() });
    } catch (err) {
      setError(String(err));
      setSaving(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <label>
        서비스
        <select value={v.serviceId} onChange={(e) => pickService(e.target.value)}>
          {CATALOG.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
          <option value={CUSTOM_SERVICE_ID}>직접 입력…</option>
        </select>
      </label>
      {v.serviceId === CUSTOM_SERVICE_ID && (
        <label>
          서비스 이름
          <input value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="예: Notion AI" />
        </label>
      )}
      <label>
        요금제
        {service ? (
          <select value={service.plans.some((p) => p.name === v.plan) ? v.plan : ""} onChange={(e) => pickPlan(e.target.value)}>
            {!service.plans.some((p) => p.name === v.plan) && <option value="">{v.plan || "선택"}</option>}
            {service.plans.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
        ) : (
          <input value={v.plan} onChange={(e) => set("plan", e.target.value)} placeholder="예: Plus" />
        )}
      </label>
      <div className="row">
        <label>
          금액
          <input type="number" step="0.01" min="0" value={v.price} onChange={(e) => set("price", Number(e.target.value))} />
        </label>
        <label>
          통화
          <select value={v.currency} onChange={(e) => set("currency", e.target.value)}>
            <option>USD</option>
            <option>KRW</option>
          </select>
        </label>
        <label>
          주기
          <select value={v.billingCycle} onChange={(e) => set("billingCycle", e.target.value as BillingCycle)}>
            {CYCLES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="row">
        <label>
          다음 결제일
          <input
            type="date"
            value={v.nextBillingDate ?? ""}
            onChange={(e) => set("nextBillingDate", e.target.value || null)}
            disabled={v.billingCycle === "usage"}
          />
        </label>
        <label>
          며칠 전 알림
          <input
            type="number"
            min="0"
            max="30"
            value={v.remindDaysBefore}
            onChange={(e) => set("remindDaysBefore", Number(e.target.value))}
          />
        </label>
      </div>
      <label>
        결제 관리 페이지 URL
        <input value={v.billingUrl} onChange={(e) => set("billingUrl", e.target.value)} placeholder="https://" />
      </label>
      <label>
        메모
        <textarea rows={2} value={v.notes} onChange={(e) => set("notes", e.target.value)} />
      </label>
      {service && (
        <p className="hint">요금제 금액은 참고용 정가입니다. 실제 결제 금액으로 고쳐 주세요.</p>
      )}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button type="button" className="ghost" onClick={onCancel}>
          취소
        </button>
        <button type="submit" disabled={saving}>
          {initial ? "저장" : "추가"}
        </button>
      </div>
    </form>
  );
}
