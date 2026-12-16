import { useEffect, useMemo, useState } from "react";
import type { Detection } from "../lib/mailParser";
import { applyDetections, dismissDetection, previewPlans, scanMail } from "../lib/mailSync";
import { formatMoney } from "../lib/money";
import { IS_DESKTOP, deleteSecret, hasSecret, openExternal, setSecret } from "../lib/platform";
import { saveSettings } from "../lib/repo";
import type { AppData } from "../lib/store";

const KIND_LABEL = { receipt: "결제", "scheduled-change": "예약 변경", cancel: "해지" } as const;

export function MailImport({ data }: { data: AppData }) {
  const { settings } = data;
  const [user, setUser] = useState(settings.mailUser);
  const [host, setHost] = useState(settings.mailHost);
  const [password, setPassword] = useState("");
  const [hasPw, setHasPw] = useState(false);
  const [days, setDays] = useState(365);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [found, setFound] = useState<Detection[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  useEffect(() => {
    hasSecret("mail_app_password").then(setHasPw).catch(() => setHasPw(false));
  }, []);

  const preview = useMemo(() => (found ? previewPlans(found, data.subs) : []), [found, data.subs]);
  const key = (d: Detection) => `${d.mailId}|${d.kind}`;

  async function run(fn: () => Promise<string | void>) {
    setBusy(true);
    setMsg(null);
    try {
      const m = await fn();
      if (m) setMsg(m);
    } catch (e) {
      setMsg(`오류: ${e}`);
    } finally {
      setBusy(false);
    }
  }

  const connect = () =>
    run(async () => {
      await saveSettings({ ...settings, mailUser: user.trim(), mailHost: host.trim() || "imap.gmail.com" });
      if (password.trim()) {
        await setSecret("mail_app_password", password.replace(/\s+/g, ""));
        setPassword("");
        setHasPw(true);
      }
      await data.reload();
      return "저장했습니다.";
    });

  const scan = () =>
    run(async () => {
      const ds = await scanMail(days);
      setFound(ds);
      setSelected(new Set(ds.filter((d) => d.confidence === "high").map(key)));
      await data.reload();
      return ds.length ? `새로 찾은 항목 ${ds.length}건` : "새로 찾은 결제·변경 메일이 없습니다.";
    });

  const apply = () =>
    run(async () => {
      if (!found) return;
      const chosen = found.filter((d) => selected.has(key(d)));
      const rest = found.filter((d) => !selected.has(key(d)));
      const done = await applyDetections(chosen);
      setFound(rest);
      await data.reload();
      return done.length ? `반영: ${done.join(" / ")}` : "반영할 변경이 없었습니다 (이미 최신).";
    });

  const dismiss = (d: Detection) =>
    run(async () => {
      await dismissDetection(d);
      setFound((f) => f?.filter((x) => x !== d) ?? null);
    });

  return (
    <div>
      <div className="page-head">
        <h1>메일에서 가져오기</h1>
        {settings.mailLastChecked && (
          <span className="muted">마지막 확인 {new Date(settings.mailLastChecked).toLocaleString("ko-KR")}</span>
        )}
      </div>

      {!IS_DESKTOP && <p className="error">메일 연결은 데스크톱 앱에서만 됩니다. 브라우저 미리보기에서는 화면만 볼 수 있어요.</p>}

      <section className="panel form">
        <h2>메일 연결 (IMAP)</h2>
        <p className="hint">
          결제 영수증과 요금제 변경 안내 메일을 찾아 구독을 자동으로 등록하고 갱신합니다. 메일은 읽기 전용으로 열고, 알려진 결제
          발신자(OpenAI, Anthropic, Cursor, GitHub, Google Play, Stripe, Apple 등)의 메일만 내려받아 이 컴퓨터에서만 처리합니다.
        </p>
        <p className="hint">
          Gmail: Google 계정에서 2단계 인증을 켠 뒤{" "}
          <button className="link" onClick={() => openExternal("https://myaccount.google.com/apppasswords")}>
            앱 비밀번호 만들기 ↗
          </button>
          에서 16자리 비밀번호를 만들어 넣으세요. 비밀번호는 OS 키체인에만 저장됩니다.
        </p>
        <div className="row">
          <label>
            메일 주소
            <input value={user} onChange={(e) => setUser(e.target.value)} placeholder="you@gmail.com" />
          </label>
          <label>
            IMAP 서버
            <input value={host} onChange={(e) => setHost(e.target.value)} placeholder="imap.gmail.com" />
          </label>
        </div>
        <div className="row">
          <label>
            앱 비밀번호 {hasPw && <span className="status active">저장됨</span>}
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={hasPw ? "바꾸려면 새로 입력" : "xxxx xxxx xxxx xxxx"}
              disabled={!IS_DESKTOP}
            />
          </label>
          <button onClick={connect} disabled={busy || !user.trim()}>
            저장
          </button>
          <button
            className="ghost danger"
            disabled={busy || !hasPw}
            onClick={() =>
              run(async () => {
                await deleteSecret("mail_app_password");
                setHasPw(false);
                return "앱 비밀번호를 삭제했습니다.";
              })
            }
          >
            연결 해제
          </button>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.mailAutoApply}
            onChange={async (e) => {
              await saveSettings({ ...settings, mailAutoApply: e.target.checked });
              await data.reload();
            }}
          />
          확실한 항목은 자동 반영 (앱 실행 시, 그리고 6시간마다 새 메일 확인)
        </label>
      </section>

      <section className="panel">
        <div className="row">
          <label className="form">
            <span className="hint">검색 기간</span>
            <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
              <option value={30}>최근 30일</option>
              <option value={90}>최근 3개월</option>
              <option value={365}>최근 1년</option>
              <option value={730}>최근 2년</option>
            </select>
          </label>
          <button onClick={scan} disabled={busy || !IS_DESKTOP || !hasPw || !settings.mailUser}>
            {busy ? "찾는 중…" : "지금 메일 확인"}
          </button>
        </div>
        {msg && <p className={msg.startsWith("오류") ? "error" : "muted"}>{msg}</p>}

        {found && found.length > 0 && (
          <>
            <ul className="candidates">
              {preview.map(({ detection: d, plan }) => (
                <li key={key(d)}>
                  <input
                    type="checkbox"
                    checked={selected.has(key(d))}
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(key(d));
                      else next.delete(key(d));
                      setSelected(next);
                    }}
                  />
                  <div>
                    <div>
                      <span className="kind">{KIND_LABEL[d.kind]}</span>
                      <b>{d.serviceName}</b> {d.plan ?? <span className="muted">(요금제 모름)</span>}{" "}
                      {d.amount != null && d.currency && formatMoney(d.amount, d.currency)} · {d.date}
                      {d.confidence === "low" && <span className="changed"> · 확인 필요</span>}
                    </div>
                    <div className="meta">
                      → {plan.summary || "변경 없음"} · {d.subject} ({d.mailDate})
                    </div>
                  </div>
                  <button className="ghost" onClick={() => dismiss(d)} disabled={busy}>
                    무시
                  </button>
                </li>
              ))}
            </ul>
            <div className="actions">
              <button onClick={apply} disabled={busy || selected.size === 0}>
                선택한 {selected.size}건 반영
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
