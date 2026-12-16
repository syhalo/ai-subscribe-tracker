import { todayISO } from "./dates";
import { notify } from "./platform";
import { dueReminders } from "./reminders";
import { markReminded, wasReminded } from "./repo";
import { formatMoney } from "./money";
import type { Settings, Subscription } from "./types";

/** Send one notification per (subscription, billing date) inside its reminder window. */
export async function runReminders(subs: Subscription[], settings: Settings): Promise<number> {
  if (!settings.notificationsEnabled) return 0;
  let sent = 0;
  for (const u of dueReminders(subs, todayISO())) {
    if (await wasReminded(u.sub.id, u.date)) continue;
    const when = u.daysLeft === 0 ? "오늘" : `${u.daysLeft}일 후 (${u.date})`;
    await notify(
      `${u.sub.name} 결제 예정`,
      `${when} ${u.plan} ${formatMoney(u.price, u.sub.currency)} 결제됩니다.` +
        (u.changed ? ` (예약 변경 적용: 기존 ${u.sub.plan})` : ""),
    );
    await markReminded(u.sub.id, u.date);
    sent++;
  }
  return sent;
}
