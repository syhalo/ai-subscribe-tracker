import { useState } from "react";
import { ChangeDialog } from "../components/ChangeDialog";
import { SubscriptionForm } from "../components/SubscriptionForm";
import { formatMoney } from "../lib/money";
import { createSubscription, deleteSubscription, updateSubscription } from "../lib/repo";
import type { AppData } from "../lib/store";
import type { Subscription } from "../lib/types";

const CYCLE_LABEL = { monthly: "월간", yearly: "연간", usage: "사용량" } as const;

export function Subscriptions({ data }: { data: AppData }) {
  const [editing, setEditing] = useState<Subscription | "new" | null>(null);
  const [changing, setChanging] = useState<Subscription | null>(null);

  async function remove(s: Subscription) {
    if (!window.confirm(`${s.name} 구독 기록을 삭제할까요? (실제 구독은 취소되지 않습니다)`)) return;
    await deleteSubscription(s.id);
    await data.reload();
  }

  return (
    <div>
      <div className="page-head">
        <h1>구독 관리</h1>
        <button onClick={() => setEditing("new")}>+ 구독 추가</button>
      </div>

      {editing && (
        <section className="panel">
          <h2>{editing === "new" ? "구독 추가" : `${editing.name} 편집`}</h2>
          <SubscriptionForm
            initial={editing === "new" ? undefined : editing}
            onCancel={() => setEditing(null)}
            onSubmit={async (input) => {
              if (editing === "new") await createSubscription(input);
              else await updateSubscription(editing.id, input);
              setEditing(null);
              await data.reload();
            }}
          />
        </section>
      )}

      {data.subs.length === 0 ? (
        <p className="muted">등록된 구독이 없습니다.</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>서비스</th>
              <th>요금제</th>
              <th className="num">금액</th>
              <th>주기</th>
              <th>다음 결제일</th>
              <th>상태</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.subs.map((s) => (
              <tr key={s.id} className={s.status}>
                <td>{s.name}</td>
                <td>{s.plan}</td>
                <td className="num">{s.billingCycle === "usage" ? "-" : formatMoney(s.price, s.currency)}</td>
                <td>{CYCLE_LABEL[s.billingCycle]}</td>
                <td>{s.nextBillingDate ?? "-"}</td>
                <td>
                  <span className={`status ${s.status}`}>{s.status === "active" ? "구독 중" : "취소됨"}</span>
                </td>
                <td className="row-actions">
                  <button className="ghost" onClick={() => setChanging(s)}>
                    {s.status === "active" ? "변경/취소" : "다시 구독"}
                  </button>
                  <button className="ghost" onClick={() => setEditing(s)}>
                    편집
                  </button>
                  <button className="ghost danger" onClick={() => remove(s)}>
                    삭제
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {changing && (
        <ChangeDialog
          sub={changing}
          onClose={() => setChanging(null)}
          onDone={async (input, action, note) => {
            await updateSubscription(changing.id, input, { action, note });
            setChanging(null);
            await data.reload();
          }}
        />
      )}
    </div>
  );
}
