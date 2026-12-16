// Thin wrappers over desktop-only capabilities, with browser fallbacks.

import { invoke, isTauri } from "@tauri-apps/api/core";
import type { UsageProvider } from "./catalog";

export const IS_DESKTOP = isTauri();

export async function openExternal(url: string): Promise<void> {
  if (IS_DESKTOP) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (IS_DESKTOP) {
    const n = await import("@tauri-apps/plugin-notification");
    if (await n.isPermissionGranted()) return true;
    return (await n.requestPermission()) === "granted";
  }
  if (typeof Notification === "undefined") return false;
  if (Notification.permission === "granted") return true;
  return (await Notification.requestPermission()) === "granted";
}

export async function notify(title: string, body: string): Promise<void> {
  if (IS_DESKTOP) {
    const { sendNotification } = await import("@tauri-apps/plugin-notification");
    sendNotification({ title, body });
  } else if (typeof Notification !== "undefined" && Notification.permission === "granted") {
    new Notification(title, { body });
  }
}

export type SecretName = "openai_admin_key" | "anthropic_admin_key" | "mail_app_password";

export const SECRET_FOR: Record<UsageProvider, "openai_admin_key" | "anthropic_admin_key"> = {
  openai: "openai_admin_key",
  anthropic: "anthropic_admin_key",
};

export async function setSecret(name: SecretName, value: string): Promise<void> {
  if (!IS_DESKTOP) throw new Error("API 키 저장은 데스크톱 앱에서만 지원합니다.");
  await invoke("secret_set", { name, value });
}

export async function hasSecret(name: SecretName): Promise<boolean> {
  if (!IS_DESKTOP) return false;
  return invoke<boolean>("secret_has", { name });
}

export async function deleteSecret(name: SecretName): Promise<void> {
  if (!IS_DESKTOP) return;
  await invoke("secret_delete", { name });
}

export interface RawDailyCost {
  bucketStart: string;
  usd: number;
}

export async function fetchApiCosts(
  provider: UsageProvider,
  range: { startIso: string; endIso: string; startUnix: number; endUnix: number },
): Promise<RawDailyCost[]> {
  if (!IS_DESKTOP) throw new Error("사용량 조회는 데스크톱 앱에서만 지원합니다.");
  return invoke<RawDailyCost[]>("fetch_api_costs", { provider, range });
}
