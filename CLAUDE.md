# CLAUDE.md

Local-first desktop app for tracking AI subscriptions. Tauri 2 (Rust) + React 19 + TypeScript + Vite + SQLite.
UI text is Korean. The owner is a Korean-speaking data engineer; reply in Korean.

## Commands
- `npm run tauri dev` — desktop app (needs Rust + OS deps, see README)
- `npm run dev` — browser preview at :1420 (sql.js + localStorage instead of the SQLite file)
- `npm test` / `npm run typecheck` / `npm run build`
- `cargo check --manifest-path src-tauri/Cargo.toml` (needs `dist/` to exist; `npm run build` first)

## Architecture rules
- All SQL lives in `src/lib/repo.ts`; placeholders are `$1, $2…` (works in both tauri-plugin-sql and sql.js).
- Schema: `src/lib/schema.sql` is migration v1, then `src/lib/migrations/NNN_*.sql`. Register each new file both in
  `migrations()` in `src-tauri/src/lib.rs` and in `BROWSER_MIGRATIONS` in `src/lib/db.ts`. Never edit a released migration.
- Secrets (API keys) only through Rust commands in `src-tauri/src/lib.rs` → OS keychain. Never store keys in SQLite or
  localStorage. Network calls that need keys are made from Rust.
- Subscription changes are deep link + record: open the billing page, then write a `change_history` row via
  `updateSubscription(..., { action })`. There is no API to change consumer plans; don't pretend otherwise.
- Pure logic (dates, money, reminders, usage) stays framework-free and covered by `src/lib/logic.test.ts`.
- Scheduled changes live on the subscription (`pending_*` columns). `chargeOn()` in `reminders.ts` decides what a billing
  date charges; `applyDuePendingChanges()` flips them on load.
- Mail import: Rust `mail.rs` only fetches (IMAP, read-only, known senders). Parsing is `mailParser.ts` (pure, tested
  with anonymized fixtures — never commit real order ids, card digits or addresses). What a detection does to the data
  is `planDetection()` in `mailSync.ts`. Processed Message-IDs go to `mail_imports` so nothing is applied twice.
- New services: add to `CATALOG` in `src/lib/catalog.ts`. Prices are reference values only.

## Not done yet (see README roadmap)
More receipt formats, tray/background reminders, i18n, auto-update, code signing.
