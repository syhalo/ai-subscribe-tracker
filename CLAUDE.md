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
- Schema is `src/lib/schema.sql`, used by both backends. It is Tauri migration v1 — for schema changes add a new
  migration in `src-tauri/src/lib.rs` (and a matching idempotent statement for the browser path) instead of editing v1
  once released.
- Secrets (API keys) only through Rust commands in `src-tauri/src/lib.rs` → OS keychain. Never store keys in SQLite or
  localStorage. Network calls that need keys are made from Rust.
- Subscription changes are deep link + record: open the billing page, then write a `change_history` row via
  `updateSubscription(..., { action })`. There is no API to change consumer plans; don't pretend otherwise.
- Pure logic (dates, money, reminders, usage) stays framework-free and covered by `src/lib/logic.test.ts`.
- New services: add to `CATALOG` in `src/lib/catalog.ts`. Prices are reference values only.

## Not done yet (see README roadmap)
Gmail receipt parsing, tray/background reminders, i18n, auto-update, code signing.
