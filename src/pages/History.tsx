import { formatMoney } from "../lib/money";
import type { AppData } from "../lib/store";
import type { ChangeAction } from "../lib/types";

const ACTION_LABEL: Record<ChangeAction, string> = {
  create: "추가",
  edit: "편집",
  upgrade: "업그레이드",
  downgrade: "다운그레이드",
  cancel: "취소",
  resubscribe: "재구독",
  schedule: "예약 변경",
  unschedule: "예약 취소",
  delete: "삭제",
};

const money = (v: number | null, c: string | null) => (v == null ? "-" : formatMoney(v, c ?? "USD"));

export function History({ data }: { data: AppData }) {
  return (
    <div>
      <div className="page-head">
        <h1>변경 이력</h1>
      </div>
      {data.history.length === 0 ? (
        <p className="muted">아직 기록이 없습니다.</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>일시</th>
              <th>서비스</th>
              <th>변경</th>
              <th>요금제</th>
              <th className="num">금액</th>
              <th>메모</th>
            </tr>
          </thead>
          <tbody>
            {data.history.map((h) => (
              <tr key={h.id}>
                <td>{new Date(h.at).toLocaleString("ko-KR")}</td>
                <td>{h.subscriptionName ?? (h.action === "delete" ? h.note : `#${h.subscriptionId}`)}</td>
                <td>
                  <span className={`tag ${h.action}`}>{ACTION_LABEL[h.action]}</span>
                </td>
                <td>
                  {h.fromPlan && h.toPlan && h.fromPlan !== h.toPlan ? `${h.fromPlan} → ${h.toPlan}` : h.toPlan ?? h.fromPlan ?? "-"}
                </td>
                <td className="num">
                  {h.fromPrice != null && h.toPrice != null && h.fromPrice !== h.toPrice
                    ? `${money(h.fromPrice, h.currency)} → ${money(h.toPrice, h.currency)}`
                    : money(h.toPrice ?? h.fromPrice, h.currency)}
                </td>
                <td>{h.action === "delete" ? "" : h.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
