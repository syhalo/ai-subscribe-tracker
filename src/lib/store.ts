import { useCallback, useEffect, useState } from "react";
import { applyDuePendingChanges, listHistory, listSubscriptions, listUsage, loadSettings } from "./repo";
import { startOfMonth, addMonths, todayISO } from "./dates";
import { DEFAULT_SETTINGS, type ChangeRecord, type Settings, type Subscription, type UsageDay } from "./types";

export interface AppData {
  loading: boolean;
  error: string | null;
  subs: Subscription[];
  history: ChangeRecord[];
  usage: UsageDay[];
  settings: Settings;
  reload: () => Promise<void>;
}

export function useAppData(): AppData {
  const [state, setState] = useState<Omit<AppData, "reload">>({
    loading: true,
    error: null,
    subs: [],
    history: [],
    usage: [],
    settings: DEFAULT_SETTINGS,
  });

  const reload = useCallback(async () => {
    try {
      await applyDuePendingChanges(todayISO());
      const since = addMonths(startOfMonth(todayISO()), -1);
      const [subs, history, usage, settings] = await Promise.all([
        listSubscriptions(),
        listHistory(),
        listUsage(since),
        loadSettings(),
      ]);
      setState({ loading: false, error: null, subs, history, usage, settings });
    } catch (e) {
      setState((s) => ({ ...s, loading: false, error: String(e) }));
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { ...state, reload };
}
