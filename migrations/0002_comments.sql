-- Comments on a row, or on one cell of a row, in a PMU's weekly sheet.
-- Kept apart from the sheet itself so commenting never clashes with someone saving the sheet.
CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  pmu TEXT NOT NULL,
  week_of TEXT NOT NULL,
  row_id TEXT NOT NULL,
  cell TEXT,
  body TEXT NOT NULL,
  author_id TEXT NOT NULL,
  author TEXT NOT NULL,
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  resolved_by TEXT
);
CREATE INDEX comments_by_week ON comments (pmu, week_of, created_at);
