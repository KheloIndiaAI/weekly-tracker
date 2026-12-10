-- What the super admin has done that a PMU hasn't seen yet: a new priority, a comment or a follow-up note.
-- Each one leaves the PMU's bell once seen.
CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  pmu TEXT NOT NULL,
  -- 'priority', 'comment' or 'followup'
  kind TEXT NOT NULL,
  row_id TEXT NOT NULL,
  -- The sheet the comment is on, and the cell if it is on one.
  week_of TEXT,
  cell TEXT,
  -- The comment's own id, so deleting the comment takes its notification with it.
  source_id TEXT,
  body TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  seen_at TEXT
);
CREATE INDEX notifications_unseen ON notifications (pmu, seen_at, created_at);
-- Whether a PMU has seen a priority is now kept with its notification.
ALTER TABLE priorities DROP COLUMN seen_at;
