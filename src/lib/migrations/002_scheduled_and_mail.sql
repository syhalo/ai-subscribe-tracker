-- v2: plan changes that take effect on a future date, and e-mail import log.
ALTER TABLE subscriptions ADD COLUMN pending_action TEXT;          -- change | cancel | NULL
ALTER TABLE subscriptions ADD COLUMN pending_plan TEXT;
ALTER TABLE subscriptions ADD COLUMN pending_price REAL;
ALTER TABLE subscriptions ADD COLUMN pending_effective_date TEXT;  -- YYYY-MM-DD

CREATE TABLE IF NOT EXISTS mail_imports (
  mail_id      TEXT PRIMARY KEY,     -- Message-ID header
  subject      TEXT NOT NULL DEFAULT '',
  received_at  TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL,        -- applied | dismissed
  detection    TEXT NOT NULL DEFAULT '', -- JSON of what was detected
  handled_at   TEXT NOT NULL
);
