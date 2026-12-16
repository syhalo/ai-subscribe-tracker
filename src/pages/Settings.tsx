import { useEffect, useState } from "react";
import type { UsageProvider } from "../lib/catalog";
import {
  IS_DESKTOP,
  SECRET_FOR,
  deleteSecret,
  ensureNotificationPermission,
  hasSecret,
  notify,
  openExternal,
  setSecret,
} from "../lib/platform";
import { exportAll, saveSettings } from "../lib/repo";
import type { AppData } from "../lib/store";
import type { Settings } from "../lib/types";
import { refreshUsage } from "../lib/usage";

const PROVIDERS: { id: UsageProvider; name: string; keyHelp: string; keyUrl: string }[] = [
  {
    id: "openai",
    name: "OpenAI API",
    keyHelp: "Admin key (sk-admin-…) 필요. 조직 Owner가 발급합니다.",
    keyUrl: "https://platform.openai.com/settings/organization/admin-keys",
  },
  {
    id: "anthropic",
    name: "Claude API",
    keyHelp: "Admin key (sk-ant-admin…) 필요. 조직 admin이 발급합니다.",
    keyUrl: "https://platform.claude.com/settings/admin-keys",
  },
];

export function SettingsPage({ data }: { data: AppData }) {
  const [s, setS] = useState<Settings>(data.settings);
  const [saved, setSaved] = useState(false);

  async function save(next: Settings) {
    setS(next);
    await saveSettings(next);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
    await data.reload();
  }

  async function testNotification() {
    if (await ensureNotificationPermission()) await notify("AI Subscribe Tracker", "알림이 정상 동작합니다.");
    else alert("알림 권한이 없습니다. OS 설정에서 허용해 주세요.");
  }

  async function downloadBackup() {
    const json = await exportAll();
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `ai-subscriptions-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="settings">
      <div className="page-head">
        <h1>설정</h1>
        {saved && <span className="muted">저장됨</span>}
      </div>

      <section className="panel form">
        <h2>통화</h2>
        <div className="row">
          <label>
            합계 표시 통화
            <select
              value={s.baseCurrency}
              onChange={(e) => save({ ...s, baseCurrency: e.target.value as Settings["baseCurrency"] })}
            >
              <option value="KRW">KRW (원)</option>
              <option value="USD">USD ($)</option>
            </select>
          </label>
          <label>
            환율 (1 USD = ? 원)
            <input
              type="number"
              min="1"
              value={s.usdToKrw}
              onChange={(e) => setS({ ...s, usdToKrw: Number(e.target.value) })}
              onBlur={() => s.usdToKrw > 0 && save(s)}
            />
          </label>
        </div>
      </section>

      <section className="panel form">
        <h2>결제일 알림</h2>
        <label className="check">
          <input
            type="checkbox"
            checked={s.notificationsEnabled}
            onChange={async (e) => {
              if (e.target.checked) await ensureNotificationPermission();
              await save({ ...s, notificationsEnabled: e.target.checked });
            }}
          />
          결제일 전에 데스크톱 알림 받기 (구독별 "며칠 전 알림" 기준, 앱이 실행 중일 때)
        </label>
        <div>
          <button className="ghost" onClick={testNotification}>
            테스트 알림 보내기
          </button>
        </div>
      </section>

      <section className="panel">
        <h2>API 사용량 연결</h2>
        <p className="hint">
          키는 이 컴퓨터의 OS 키체인에만 저장되고, 앱 DB나 외부 서버로 보내지 않습니다. 각 서비스의 비용 API에 직접
          요청합니다.
        </p>
        {!IS_DESKTOP && <p className="error">브라우저 미리보기에서는 사용할 수 없습니다. 데스크톱 앱으로 실행하세요.</p>}
        {PROVIDERS.map((p) => (
          <ProviderKey key={p.id} provider={p} onRefreshed={data.reload} />
        ))}
      </section>

      <section className="panel">
        <h2>백업</h2>
        <p className="hint">모든 데이터는 이 컴퓨터의 SQLite 파일에 저장됩니다. JSON으로 내보내 보관할 수 있어요.</p>
        <button className="ghost" onClick={downloadBackup}>
          JSON 내보내기
        </button>
      </section>
    </div>
  );
}

function ProviderKey({
  provider,
  onRefreshed,
}: {
  provider: (typeof PROVIDERS)[number];
  onRefreshed: () => Promise<void>;
}) {
  const [has, setHas] = useState(false);
  const [value, setValue] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const secret = SECRET_FOR[provider.id];

  useEffect(() => {
    hasSecret(secret).then(setHas).catch(() => setHas(false));
  }, [secret]);

  async function run(fn: () => Promise<string>) {
    setBusy(true);
    setMsg(null);
    try {
      setMsg(await fn());
    } catch (e) {
      setMsg(`오류: ${e}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="provider">
      <div className="provider-head">
        <b>{provider.name}</b>
        <span className={`status ${has ? "active" : "canceled"}`}>{has ? "연결됨" : "미연결"}</span>
      </div>
      <p className="hint">
        {provider.keyHelp}{" "}
        <button className="link" onClick={() => openExternal(provider.keyUrl)}>
          키 발급 페이지 ↗
        </button>
      </p>
      <div className="row">
        <input
          type="password"
          placeholder={has ? "새 키로 교체하려면 입력" : "Admin API key"}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          disabled={!IS_DESKTOP}
        />
        <button
          disabled={!IS_DESKTOP || busy || !value.trim()}
          onClick={() =>
            run(async () => {
              await setSecret(secret, value);
              setValue("");
              setHas(true);
              return "키를 키체인에 저장했습니다.";
            })
          }
        >
          저장
        </button>
        <button
          className="ghost"
          disabled={!IS_DESKTOP || busy || !has}
          onClick={() =>
            run(async () => {
              const days = await refreshUsage(provider.id);
              await onRefreshed();
              return `${days.length}일치 비용을 가져왔습니다.`;
            })
          }
        >
          사용량 새로고침
        </button>
        <button
          className="ghost danger"
          disabled={!IS_DESKTOP || busy || !has}
          onClick={() =>
            run(async () => {
              await deleteSecret(secret);
              setHas(false);
              return "키를 삭제했습니다.";
            })
          }
        >
          키 삭제
        </button>
      </div>
      {msg && <p className={msg.startsWith("오류") ? "error" : "muted"}>{msg}</p>}
    </div>
  );
}
