-- Local SQLite schema. Shared by the desktop app (tauri-plugin-sql migration)
-- and the browser preview (sql.js). Keep statements idempotent.

CREATE TABLE IF NOT EXISTS subscriptions (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  service_id         TEXT NOT NULL,          -- catalog id, or 'custom'
  name               TEXT NOT NULL,
  plan               TEXT NOT NULL DEFAULT '',
  price              REAL NOT NULL DEFAULT 0,
  currency           TEXT NOT NULL DEFAULT 'USD',
  billing_cycle      TEXT NOT NULL DEFAULT 'monthly', -- monthly | yearly | usage
  next_billing_date  TEXT,                   -- YYYY-MM-DD
  status             TEXT NOT NULL DEFAULT 'active',  -- active | canceled
  billing_url        TEXT NOT NULL DEFAULT '',
  usage_provider     TEXT,                   -- openai | anthropic | NULL
  remind_days_before INTEGER NOT NULL DEFAULT 3,
  notes              TEXT NOT NULL DEFAULT '',
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS change_history (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  subscription_id INTEGER NOT NULL,
  action          TEXT NOT NULL,  -- create | edit | upgrade | downgrade | cancel | resubscribe | delete
  from_plan       TEXT,
  to_plan         TEXT,
  from_price      REAL,
  to_price        REAL,
  currency        TEXT,
  note            TEXT NOT NULL DEFAULT '',
  at              TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS usage_daily (
  provider     TEXT NOT NULL,   -- openai | anthropic
  day          TEXT NOT NULL,   -- YYYY-MM-DD (UTC)
  usd          REAL NOT NULL,
  fetched_at   TEXT NOT NULL,
  PRIMARY KEY (provider, day)
);

CREATE TABLE IF NOT EXISTS reminders_sent (
  subscription_id INTEGER NOT NULL,
  billing_date    TEXT NOT NULL,
  sent_at         TEXT NOT NULL,
  PRIMARY KEY (subscription_id, billing_date)
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
