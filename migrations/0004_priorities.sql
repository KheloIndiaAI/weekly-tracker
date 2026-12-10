-- Today's priorities: the tasks the super admin has starred. Kept apart from the sheets, so the PMUs' own data is
-- never touched. A row keeps its id from week to week, so its star carries over with it until it is done.
CREATE TABLE priorities (
  pmu TEXT NOT NULL,
  row_id TEXT NOT NULL,
  marked_at TEXT NOT NULL,
  -- When the PMU's own login opened the notification. Empty means it is still new to them.
  seen_at TEXT,
  PRIMARY KEY (pmu, row_id)
);
