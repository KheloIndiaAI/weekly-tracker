-- The super admin's follow-up tracking for items on the PMUs' sheets. Kept apart from the sheets, so the PMUs'
-- own data is never touched. Rows keep their id from week to week, so a follow-up carries over with its item.
CREATE TABLE followups (
  pmu TEXT NOT NULL,
  row_id TEXT NOT NULL,
  -- 'daily', 'weekly' or 'off'. Empty means: worked out from priority and due date.
  cadence TEXT,
  -- The date this item is next to be followed up.
  next_on TEXT,
  note TEXT NOT NULL DEFAULT '',
  last_at TEXT,
  last_by TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (pmu, row_id)
);
-- Every follow-up the admin has logged, newest last.
CREATE TABLE followup_log (
  id TEXT PRIMARY KEY,
  pmu TEXT NOT NULL,
  row_id TEXT NOT NULL,
  at TEXT NOT NULL,
  by_name TEXT NOT NULL,
  note TEXT NOT NULL
);
CREATE INDEX followup_log_by_row ON followup_log (pmu, row_id, at);
