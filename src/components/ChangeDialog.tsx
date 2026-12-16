// Plan change flow. No AI service offers a public API to change a consumer
// subscription, so the app opens the service's own billing page and then
// records what the user did there (plan, price, dates) in the local history.

import { useState } from "react";
import { findService } from "../lib/catalog";
import { addMonths, cycleMonths, nextBillingOnOrAfter, todayISO } from "../lib/dates";
import { formatMoney } from "../lib/money";
import { clearPending } from "../lib/repo";
import { openExternal } from "../lib/platform";
import type { ChangeAction, Subscription, SubscriptionInput } from "../lib/types";

type Action = Extract<ChangeAction, "upgrade" | "downgrade" | "cancel" | "resubscribe">;

const LABEL: Record<Action, string> = {
  upgrade: "업그레이드",
  downgrade: "다운그레이드",
  cancel: "구독 취소",
  resubscribe: "다시 구독",
};

interface Props {
  sub: Subscription;
  onDone: (input: SubscriptionInput, action: ChangeAction, note: string) => Promise<void>;
  onClose: () => void;
}

export function ChangeDialog({ sub, onDone, onClose }: Props) {
  const actions: Action[] = sub.status === "active" ? ["upgrade", "downgrade", "cancel"] : ["resubscribe"];
  const [action, setAction] = useState<Action>(actions[0]);
  const [opened, setOpened] = useState(false);
  const [plan, setPlan] = useState(sub.plan);
  const [price, setPrice] = useState(sub.price);
  const [nextDate, setNextDate] = useState(sub.nextBillingDate ?? todayISO());
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const service = findService(sub.serviceId);
  const nextBilling =
    sub.nextBillingDate && sub.billingCycle !== "usage"
      ? nextBillingOnOrAfter(sub.nextBillingDate, sub.billingCycle, todayISO())
      : null;
  // Most services apply downgrades and cancellations at the end of the paid period.
  const [timing, setTiming] = useState<"now" | "next">("now");
  const [effectiveDate, setEffectiveDate] = useState(nextBilling ?? todayISO());
  const canSchedule = action !== "resubscribe";

  function pickAction(a: Action) {
    setAction(a);
    setTiming(a === "upgrade" || a === "resubscribe" || !nextBilling ? "now" : "next");
  }

  async function open() {
    try {
      const url = sub.billingUrl || service?.manageUrl;
      if (!url) return setError("결제 관리 페이지 URL이 없습니다. 구독 편집에서 추가하세요.");
      await openExternal(url);
      setOpened(true);
    } catch (e) {
      setError(String(e));
    }
  }

  function pickPlan(name: string) {
    setPlan(name);
    const p = service?.plans.find((x) => x.name === name);
    if (p) setPrice(p.price);
  }

  async function save() {
    if (canSchedule && timing === "next") {
      const input: SubscriptionInput = {
        ...sub,
        pendingAction: action === "cancel" ? "cancel" : "change",
        pendingPlan: action === "cancel" ? null : plan,
        pendingPrice: action === "cancel" ? null : price,
        pendingEffectiveDate: effectiveDate,
      };
      const what = action === "cancel" ? "해지" : `${plan} ${formatMoney(price, sub.currency)}`;
      try {
        await onDone(input, "schedule", [`${effectiveDate}부터 ${what}`, note].filter(Boolean).join(" · "));
      } catch (e) {
        setError(String(e));
      }
      return;
    }
    const input: SubscriptionInput = clearPending({ ...sub });
    if (action === "cancel") {
      input.status = "canceled";
    } else {
      input.plan = plan;
      input.price = price;
      if (action === "resubscribe") {
        input.status = "active";
        input.nextBillingDate = sub.billingCycle === "usage" ? null : nextDate;
      } else if (sub.billingCycle !== "usage") {
        input.nextBillingDate = nextDate;
      }
    }
    try {
      await onDone(input, action, note);
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`${sub.name} 구독 변경`}>
        <h2>{sub.name} 구독 변경</h2>
        <div className="segmented">
          {actions.map((a) => (
            <button key={a} className={a === action ? "on" : ""} onClick={() => pickAction(a)}>
              {LABEL[a]}
            </button>
          ))}
        </div>

        {sub.pendingAction && (
          <div className="pending-box">
            <span>
              예약됨: <b>{sub.pendingEffectiveDate}</b>부터{" "}
              {sub.pendingAction === "cancel"
                ? "해지"
                : `${sub.pendingPlan} ${formatMoney(sub.pendingPrice ?? 0, sub.currency)}`}
            </span>
            <button className="ghost" onClick={() => onDone(clearPending({ ...sub }), "unschedule", "")}>
              예약 취소
            </button>
          </div>
        )}
        <ol className="steps">
          <li>
            <p>
              {sub.name}의 결제 관리 페이지에서 직접 <b>{LABEL[action]}</b>을(를) 진행하세요.
            </p>
            <button onClick={open}>결제 페이지 열기 ↗</button>
            {service?.pricingUrl && action !== "cancel" && (
              <button className="ghost" onClick={() => openExternal(service.pricingUrl!)}>
                요금제 비교 ↗
              </button>
            )}
          </li>
          <li>
            <p>완료했다면 바뀐 내용을 기록하세요. {opened ? "" : "(페이지를 열지 않고 바로 기록해도 됩니다.)"}</p>
            {canSchedule && (
              <div className="segmented small">
                <button className={timing === "now" ? "on" : ""} onClick={() => setTiming("now")}>
                  지금 바로 적용됨
                </button>
                <button className={timing === "next" ? "on" : ""} onClick={() => setTiming("next")}>
                  다음 결제일부터 적용됨
                </button>
              </div>
            )}
            {canSchedule && timing === "next" && (
              <div className="form">
                <label>
                  적용일
                  <input type="date" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} />
                  <span className="hint">
                    그 전까지는 지금 요금제로 표시되고, 적용일이 지나면 자동으로 바뀝니다.
                  </span>
                </label>
              </div>
            )}
            {action !== "cancel" && (
              <div className="form">
                <div className="row">
                  <label>
                    새 요금제
                    {service ? (
                      <select value={plan} onChange={(e) => pickPlan(e.target.value)}>
                        {!service.plans.some((p) => p.name === plan) && <option value={plan}>{plan}</option>}
                        {service.plans.map((p) => (
                          <option key={p.name}>{p.name}</option>
                        ))}
                      </select>
                    ) : (
                      <input value={plan} onChange={(e) => setPlan(e.target.value)} />
                    )}
                  </label>
                  <label>
                    금액 ({sub.currency})
                    <input type="number" step="0.01" min="0" value={price} onChange={(e) => setPrice(Number(e.target.value))} />
                  </label>
                </div>
                {sub.billingCycle !== "usage" && timing === "now" && (
                  <label>
                    다음 결제일
                    <input type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} />
                    {action === "resubscribe" && (
                      <span className="hint">
                        오늘 결제했다면 {addMonths(todayISO(), cycleMonths(sub.billingCycle))}
                        <button
                          type="button"
                          className="link"
                          onClick={() => setNextDate(addMonths(todayISO(), cycleMonths(sub.billingCycle)))}
                        >
                          적용
                        </button>
                      </span>
                    )}
                  </label>
                )}
              </div>
            )}
            {action === "cancel" && timing === "now" && (
              <p className="hint">취소로 기록하면 월 합계와 결제 알림에서 빠집니다. 나중에 "다시 구독"으로 되돌릴 수 있어요.</p>
            )}
            <div className="form" style={{ marginTop: 12 }}>
              <label>
                메모
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="예: 연말까지 사용 후 해지" />
              </label>
            </div>
          </li>
        </ol>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button className="ghost" onClick={onClose}>
            닫기
          </button>
          <button onClick={save}>
            {LABEL[action]} {canSchedule && timing === "next" ? "예약" : "기록"}
          </button>
        </div>
      </div>
    </div>
  );
}
