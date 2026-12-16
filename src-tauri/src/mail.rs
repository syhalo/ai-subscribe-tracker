//! Read-only IMAP fetch of billing e-mails.
//!
//! The app password lives in the OS keychain (secret `mail_app_password`).
//! Mail is opened with EXAMINE (read-only) and fetched with BODY.PEEK so
//! nothing is marked as read. Only messages from the given sender patterns
//! are downloaded; parsing into subscriptions happens in the UI
//! (`src/lib/mailParser.ts`) so it can be unit-tested and extended.

use mail_parser::MessageParser;
use serde::{Deserialize, Serialize};

const MAX_MESSAGES: usize = 300;
const MAX_TEXT: usize = 20_000;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MailQuery {
    pub host: String,
    pub port: u16,
    pub username: String,
    /// Substrings matched against the From header (IMAP SEARCH FROM).
    pub senders: Vec<String>,
    /// IMAP date, e.g. "16-Dec-2025".
    pub since: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MailItem {
    pub id: String,
    pub from: String,
    pub subject: String,
    /// RFC 3339
    pub date: String,
    pub text: String,
}

fn find_all_mail(session: &mut imap::Session<native_tls::TlsStream<std::net::TcpStream>>) -> String {
    // Gmail exposes every message (including archived ones) in the folder
    // flagged \All; its display name is localized, so look it up.
    if let Ok(names) = session.list(Some(""), Some("*")) {
        for n in names.iter() {
            let is_all = n.attributes().iter().any(|a| {
                matches!(a, imap::types::NameAttribute::Custom(c) if c.eq_ignore_ascii_case("\\All"))
            });
            if is_all {
                return n.name().to_string();
            }
        }
    }
    "INBOX".to_string()
}

fn quote(s: &str) -> String {
    format!("\"{}\"", s.replace('\\', "").replace('"', ""))
}

pub fn fetch(q: MailQuery, password: String) -> Result<Vec<MailItem>, String> {
    let tls = native_tls::TlsConnector::builder()
        .build()
        .map_err(|e| e.to_string())?;
    let client = imap::connect((q.host.as_str(), q.port), q.host.as_str(), &tls)
        .map_err(|e| format!("IMAP 연결 실패: {e}"))?;
    let mut session = client
        .login(&q.username, &password)
        .map_err(|e| format!("IMAP 로그인 실패 (앱 비밀번호 확인): {}", e.0))?;

    let mailbox = find_all_mail(&mut session);
    session
        .examine(&mailbox)
        .map_err(|e| format!("메일함 열기 실패: {e}"))?;

    let mut uids: Vec<u32> = Vec::new();
    for sender in &q.senders {
        let query = format!("SINCE {} FROM {}", q.since, quote(sender));
        match session.uid_search(&query) {
            Ok(found) => uids.extend(found),
            Err(e) => return Err(format!("메일 검색 실패: {e}")),
        }
    }
    uids.sort_unstable();
    uids.dedup();
    // newest first, capped
    let uids: Vec<u32> = uids.into_iter().rev().take(MAX_MESSAGES).collect();

    let mut out = Vec::new();
    for chunk in uids.chunks(25) {
        let set = chunk
            .iter()
            .map(|u| u.to_string())
            .collect::<Vec<_>>()
            .join(",");
        let fetches = session
            .uid_fetch(&set, "BODY.PEEK[]")
            .map_err(|e| format!("메일 가져오기 실패: {e}"))?;
        for f in fetches.iter() {
            let Some(raw) = f.body() else { continue };
            let Some(msg) = MessageParser::default().parse(raw) else { continue };
            let from = msg
                .from()
                .and_then(|a| a.first())
                .and_then(|a| a.address())
                .unwrap_or_default()
                .to_string();
            let mut text = msg.body_text(0).map(|t| t.to_string()).unwrap_or_default();
            if text.chars().count() > MAX_TEXT {
                text = text.chars().take(MAX_TEXT).collect();
            }
            out.push(MailItem {
                id: msg
                    .message_id()
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| format!("uid-{}", f.uid.unwrap_or_default())),
                from,
                subject: msg.subject().unwrap_or_default().to_string(),
                date: msg.date().map(|d| d.to_rfc3339()).unwrap_or_default(),
                text,
            });
        }
    }
    let _ = session.logout();
    Ok(out)
}
