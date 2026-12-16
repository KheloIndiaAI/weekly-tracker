-- The weeks (by their Monday) that need no automatic sheet: one was already carried over, or one was deleted on purpose.
CREATE TABLE IF NOT EXISTS week_rollovers (
  pmu TEXT NOT NULL,
  week_of TEXT NOT NULL,
  PRIMARY KEY (pmu, week_of)
);
