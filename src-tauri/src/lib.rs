//! Rust side of AI Subscribe Tracker.
//!
//! Everything that touches secrets lives here so API keys never sit in the
//! web view's storage:
//! - `secret_*` commands store admin API keys in the OS keychain
//!   (macOS Keychain, Windows Credential Manager, Secret Service on Linux).
//! - `fetch_api_costs` reads a key from the keychain and calls the provider's
//!   cost API, returning daily USD totals to the UI.

mod mail;

use serde::{Deserialize, Serialize};
use tauri_plugin_sql::{Migration, MigrationKind};

const KEYRING_SERVICE: &str = "ai-subscribe-tracker";
const ALLOWED_SECRETS: &[&str] = &["openai_admin_key", "anthropic_admin_key", "mail_app_password"];

fn check_name(name: &str) -> Result<(), String> {
    if ALLOWED_SECRETS.contains(&name) {
        Ok(())
    } else {
        Err(format!("unknown secret: {name}"))
    }
}

fn entry(name: &str) -> Result<keyring::Entry, String> {
    check_name(name)?;
    keyring::Entry::new(KEYRING_SERVICE, name).map_err(|e| e.to_string())
}

fn read_secret(name: &str) -> Result<Option<String>, String> {
    match entry(name)?.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn secret_set(name: String, value: String) -> Result<(), String> {
    entry(&name)?
        .set_password(value.trim())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn secret_has(name: String) -> Result<bool, String> {
    Ok(read_secret(&name)?.is_some())
}

#[tauri::command]
fn secret_delete(name: String) -> Result<(), String> {
    match entry(&name)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CostRange {
    /// RFC 3339, inclusive (used by Anthropic)
    start_iso: String,
    /// RFC 3339, exclusive (used by Anthropic)
    end_iso: String,
    /// Unix seconds, inclusive (used by OpenAI)
    start_unix: i64,
    /// Unix seconds, exclusive (used by OpenAI)
    end_unix: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DailyCost {
    /// RFC 3339 or unix-seconds string of the bucket start, as the provider returned it
    bucket_start: String,
    usd: f64,
}

// ---- OpenAI: GET /v1/organization/costs (admin key) ----
#[derive(Deserialize)]
struct OaPage {
    data: Vec<OaBucket>,
    has_more: Option<bool>,
    next_page: Option<String>,
}
#[derive(Deserialize)]
struct OaBucket {
    start_time: i64,
    results: Vec<OaResult>,
}
#[derive(Deserialize)]
struct OaResult {
    amount: Option<OaAmount>,
}
#[derive(Deserialize)]
struct OaAmount {
    value: f64,
}

async fn fetch_openai(key: &str, r: &CostRange) -> Result<Vec<DailyCost>, String> {
    let client = reqwest::Client::new();
    let mut out = Vec::new();
    let mut page: Option<String> = None;
    loop {
        let mut q: Vec<(&str, String)> = vec![
            ("start_time", r.start_unix.to_string()),
            ("end_time", r.end_unix.to_string()),
            ("bucket_width", "1d".into()),
            ("limit", "180".into()),
        ];
        if let Some(p) = &page {
            q.push(("page", p.clone()));
        }
        let resp = client
            .get("https://api.openai.com/v1/organization/costs")
            .bearer_auth(key)
            .query(&q)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        let status = resp.status();
        if !status.is_success() {
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("OpenAI {status}: {}", truncate(&body)));
        }
        let p: OaPage = resp.json().await.map_err(|e| e.to_string())?;
        for b in p.data {
            let usd = b
                .results
                .iter()
                .filter_map(|x| x.amount.as_ref().map(|a| a.value))
                .sum();
            out.push(DailyCost {
                bucket_start: b.start_time.to_string(),
                usd,
            });
        }
        match (p.has_more.unwrap_or(false), p.next_page) {
            (true, Some(n)) => page = Some(n),
            _ => break,
        }
    }
    Ok(out)
}

// ---- Anthropic: GET /v1/organizations/cost_report (admin key) ----
#[derive(Deserialize)]
struct AnPage {
    data: Vec<AnBucket>,
    has_more: bool,
    next_page: Option<String>,
}
#[derive(Deserialize)]
struct AnBucket {
    starting_at: String,
    results: Vec<AnResult>,
}
#[derive(Deserialize)]
struct AnResult {
    /// Decimal string in the lowest currency unit (cents for USD).
    amount: String,
}

async fn fetch_anthropic(key: &str, r: &CostRange) -> Result<Vec<DailyCost>, String> {
    let client = reqwest::Client::new();
    let mut out = Vec::new();
    let mut page: Option<String> = None;
    loop {
        let mut q: Vec<(&str, String)> = vec![
            ("starting_at", r.start_iso.clone()),
            ("ending_at", r.end_iso.clone()),
            ("bucket_width", "1d".into()),
            ("limit", "31".into()),
        ];
        if let Some(p) = &page {
            q.push(("page", p.clone()));
        }
        let resp = client
            .get("https://api.anthropic.com/v1/organizations/cost_report")
            .header("x-api-key", key)
            .header("anthropic-version", "2023-06-01")
            .query(&q)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        let status = resp.status();
        if !status.is_success() {
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("Anthropic {status}: {}", truncate(&body)));
        }
        let p: AnPage = resp.json().await.map_err(|e| e.to_string())?;
        for b in p.data {
            let cents: f64 = b
                .results
                .iter()
                .filter_map(|x| x.amount.parse::<f64>().ok())
                .sum();
            out.push(DailyCost {
                bucket_start: b.starting_at,
                usd: cents / 100.0,
            });
        }
        match (p.has_more, p.next_page) {
            (true, Some(n)) => page = Some(n),
            _ => break,
        }
    }
    Ok(out)
}

fn truncate(s: &str) -> String {
    s.chars().take(300).collect()
}

#[tauri::command]
async fn fetch_api_costs(provider: String, range: CostRange) -> Result<Vec<DailyCost>, String> {
    let (secret, is_openai) = match provider.as_str() {
        "openai" => ("openai_admin_key", true),
        "anthropic" => ("anthropic_admin_key", false),
        other => return Err(format!("unsupported provider: {other}")),
    };
    let key = read_secret(secret)?
        .ok_or_else(|| format!("{provider} admin key is not set (Settings)"))?;
    if is_openai {
        fetch_openai(&key, &range).await
    } else {
        fetch_anthropic(&key, &range).await
    }
}

#[tauri::command]
async fn mail_fetch(query: mail::MailQuery) -> Result<Vec<mail::MailItem>, String> {
    let password = read_secret("mail_app_password")?
        .ok_or_else(|| "메일 앱 비밀번호가 설정되지 않았습니다 (설정 > 메일 연결)".to_string())?;
    tauri::async_runtime::spawn_blocking(move || mail::fetch(query, password))
        .await
        .map_err(|e| e.to_string())?
}

fn migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "initial schema",
            sql: include_str!("../../src/lib/schema.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "scheduled plan changes and mail imports",
            sql: include_str!("../../src/lib/migrations/002_scheduled_and_mail.sql"),
            kind: MigrationKind::Up,
        },
    ]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:subscriptions.db", migrations())
                .build(),
        )
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            secret_set,
            secret_has,
            secret_delete,
            fetch_api_costs,
            mail_fetch
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
