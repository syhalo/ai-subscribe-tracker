import { useEffect, useState } from "react";
import { useAppData } from "./lib/store";
import { runReminders } from "./lib/reminderRunner";
import { IS_DESKTOP, SECRET_FOR, hasSecret } from "./lib/platform";
import { refreshUsage } from "./lib/usage";
import type { UsageProvider } from "./lib/catalog";
import { Dashboard } from "./pages/Dashboard";
import { Subscriptions } from "./pages/Subscriptions";
import { History } from "./pages/History";
import { SettingsPage } from "./pages/Settings";

type Tab = "dashboard" | "subscriptions" | "history" | "settings";
const TABS: { id: Tab; label: string }[] = [
  { id: "dashboard", label: "현황판" },
  { id: "subscriptions", label: "구독 관리" },
  { id: "history", label: "변경 이력" },
  { id: "settings", label: "설정" },
];

const HOUR = 60 * 60 * 1000;

export default function App() {
  const data = useAppData();
  const [tab, setTab] = useState<Tab>("dashboard");

  // Billing reminders: check on load and hourly while the app is open.
  useEffect(() => {
    if (data.loading) return;
    const run = () => void runReminders(data.subs, data.settings).catch(console.error);
    run();
    const t = setInterval(run, HOUR);
    return () => clearInterval(t);
  }, [data.loading, data.subs, data.settings]);

  // API usage: refresh once per launch for providers that have a key.
  const reload = data.reload;
  useEffect(() => {
    if (!IS_DESKTOP) return;
    (async () => {
      let changed = false;
      for (const p of Object.keys(SECRET_FOR) as UsageProvider[]) {
        if (!(await hasSecret(SECRET_FOR[p]))) continue;
        try {
          await refreshUsage(p);
          changed = true;
        } catch (e) {
          console.warn(`usage refresh failed for ${p}`, e);
        }
      }
      if (changed) await reload();
    })();
  }, [reload]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">AI Subscribe Tracker</div>
        <nav>
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
        {!IS_DESKTOP && <span className="badge" title="브라우저 미리보기: 데이터는 이 브라우저의 localStorage에 저장됩니다">브라우저 미리보기</span>}
      </header>
      <main>
        {data.error && <p className="error">데이터를 불러오지 못했습니다: {data.error}</p>}
        {data.loading ? (
          <p className="muted">불러오는 중…</p>
        ) : (
          <>
            {tab === "dashboard" && <Dashboard data={data} goTo={setTab} />}
            {tab === "subscriptions" && <Subscriptions data={data} />}
            {tab === "history" && <History data={data} />}
            {tab === "settings" && <SettingsPage data={data} />}
          </>
        )}
      </main>
    </div>
  );
}
