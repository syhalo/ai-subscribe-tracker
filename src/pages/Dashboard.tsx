import { useMemo, useState } from "react";
import { ChangeDialog } from "../components/ChangeDialog";
import { todayISO } from "../lib/dates";
import { convert, formatMoney, monthlyFixed } from "../lib/money";
import { openExternal } from "../lib/platform";
import { upcomingBillings } from "../lib/reminders";
import { updateSubscription } from "../lib/repo";
import type { AppData } from "../lib/store";
import type { Subscription } from "../lib/types";
import { monthTotals } from "../lib/usage";

interface Props {
  data: AppData;
  goTo: (tab: "subscriptions" | "settings") => void;
}

export function Dashboard({ data, goTo }: Props) {
  const { subs, settings, usage } = data;
  const [changing, setChanging] = useState<Subscription | null>(null);
  const today = todayISO();
  const base = settings.baseCurrency;

  const usageThisMonth = useMemo(() => monthTotals(usage, today.slice(0, 7)), [usage, today]);
  const upcoming = useMemo(() => upcomingBillings(subs, today), [subs, today]);
  const active = subs.filter((s) => s.status === "active");

  const rows = active
    .map((s) => {
      const fixed = convert(monthlyFixed(s), s.currency, settings);
      const used = s.usageProvider ? convert(usageThisMonth[s.usageProvider] ?? 0, "USD", settings) : 0;
      return { sub: s, fixed, used, total: fixed + used };
    })
    .sort((a, b) => b.total - a.total);

  const fixedTotal = rows.reduce((a, r) => a + r.fixed, 0);
  const usageTotal = rows.reduce((a, r) => a + r.used, 0);
  const max = Math.max(1, ...rows.map((r) => r.total));
  const next = upcoming[0];
  const in30 = upcoming.filter((u) => u.daysLeft <= 30);

  if (subs.length === 0) {
    return (
      <section className="empty">
        <h1>아직 등록된 구독이 없어요</h1>
        <p>쓰고 있는 AI 서비스를 추가하면 월 비용, 결제일, 사용량을 한눈에 볼 수 있어요.</p>
        <button onClick={() => goTo("subscriptions")}>구독 추가하기</button>
      </section>
    );
  }

  return (
    <div className="dashboard">
      <section className="tiles">
        <div className="tile">
          <div className="tile-label">월 예상 지출</div>
          <div className="tile-value">{formatMoney(fixedTotal + usageTotal, base)}</div>
          <div className="tile-sub">
            구독(연간은 월 환산) {formatMoney(fixedTotal, base)} + 이번 달 API {formatMoney(usageTotal, base)}
          </div>
        </div>
        <div className="tile">
          <div className="tile-label">활성 구독</div>
          <div className="tile-value">{active.length}개</div>
          <div className="tile-sub">취소됨 {subs.length - active.length}개</div>
        </div>
        <div className="tile">
          <div className="tile-label">다음 결제</div>
          {next ? (
            <>
              <div className="tile-value">{next.daysLeft === 0 ? "오늘" : `D-${next.daysLeft}`}</div>
              <div className="tile-sub">
                {next.sub.name} · {next.date} · {formatMoney(next.price, next.sub.currency)}
                {next.changed && " (변경 예정)"}
              </div>
            </>
          ) : (
            <div className="tile-value">없음</div>
          )}
        </div>
        <div className="tile">
          <div className="tile-label">30일 내 결제</div>
          <div className="tile-value">
            {formatMoney(
              in30.reduce((a, u) => a + convert(u.price, u.sub.currency, settings), 0),
              base,
            )}
          </div>
          <div className="tile-sub">{in30.length}건</div>
        </div>
      </section>

      <div className="grid-2">
        <section className="panel">
          <h2>서비스별 이번 달 비용</h2>
          <ul className="bars" aria-label="서비스별 이번 달 비용">
            {rows.map((r) => (
              <li key={r.sub.id} title={`${r.sub.name}: ${formatMoney(r.total, base)}`}>
                <span className="bar-label">{r.sub.name}</span>
                <span className="bar-track">
                  <span className="bar" style={{ width: `${(r.total / max) * 100}%` }} />
                </span>
                <span className="bar-value">{formatMoney(r.total, base)}</span>
              </li>
            ))}
          </ul>
          {settings.baseCurrency === "KRW" && (
            <p className="hint">환율 1 USD = {settings.usdToKrw.toLocaleString()}원 기준 (설정에서 변경)</p>
          )}
        </section>

        <section className="panel">
          <h2>다가오는 결제</h2>
          {upcoming.length === 0 ? (
            <p className="muted">예정된 결제가 없습니다.</p>
          ) : (
            <ul className="upcoming">
              {upcoming.slice(0, 8).map((u) => (
                <li key={u.sub.id} className={u.daysLeft <= u.sub.remindDaysBefore ? "soon" : ""}>
                  <span className="dday">{u.daysLeft === 0 ? "오늘" : `D-${u.daysLeft}`}</span>
                  <span className="up-name">
                    {u.sub.name}{" "}
                    {u.changed ? (
                      <small className="changed" title={`지금 ${u.sub.plan}, 이 결제부터 ${u.plan}`}>
                        {u.sub.plan} → {u.plan}
                      </small>
                    ) : (
                      <small>{u.plan}</small>
                    )}
                  </span>
                  <span className="up-date">{u.date}</span>
                  <span className="up-price">
                    {u.changed && <s className="muted">{formatMoney(u.sub.price, u.sub.currency)}</s>}{" "}
                    {formatMoney(u.price, u.sub.currency)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section>
        <h2>구독 서비스</h2>
        <div className="cards">
          {subs.map((s) => {
            const used = s.usageProvider ? usageThisMonth[s.usageProvider] : undefined;
            const up = upcoming.find((u) => u.sub.id === s.id);
            return (
              <article key={s.id} className={`card ${s.status}`}>
                <header>
                  <h3>{s.name}</h3>
                  <span className={`status ${s.status}`}>{s.status === "active" ? "구독 중" : "취소됨"}</span>
                </header>
                <dl>
                  <dt>요금제</dt>
                  <dd>{s.plan || "-"}</dd>
                  <dt>금액</dt>
                  <dd>
                    {s.billingCycle === "usage"
                      ? "사용량 과금"
                      : `${formatMoney(s.price, s.currency)} / ${s.billingCycle === "yearly" ? "년" : "월"}`}
                  </dd>
                  <dt>다음 결제</dt>
                  <dd>{up ? `${up.date} (D-${up.daysLeft})` : "-"}</dd>
                  {s.pendingAction && (
                    <>
                      <dt>예약</dt>
                      <dd className="changed">
                        {s.pendingEffectiveDate}부터{" "}
                        {s.pendingAction === "cancel"
                          ? "해지"
                          : `${s.pendingPlan} ${formatMoney(s.pendingPrice ?? 0, s.currency)}`}
                      </dd>
                    </>
                  )}
                  {s.usageProvider && (
                    <>
                      <dt>이번 달 사용</dt>
                      <dd>
                        {used === undefined ? (
                          <button className="link" onClick={() => goTo("settings")}>
                            API 키 연결
                          </button>
                        ) : (
                          formatMoney(used, "USD")
                        )}
                      </dd>
                    </>
                  )}
                </dl>
                <footer>
                  <button className="ghost" onClick={() => s.billingUrl && openExternal(s.billingUrl)} disabled={!s.billingUrl}>
                    결제 페이지 ↗
                  </button>
                  <button onClick={() => setChanging(s)}>{s.status === "active" ? "변경/취소" : "다시 구독"}</button>
                </footer>
              </article>
            );
          })}
        </div>
      </section>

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
