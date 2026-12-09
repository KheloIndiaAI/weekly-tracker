-- One sheet per PMU per week. `data` holds the components and their rows as JSON.
-- `version` goes up on every save, so two people saving at once never overwrite each other.
CREATE TABLE weeks (
  pmu TEXT NOT NULL,
  week_of TEXT NOT NULL,
  data TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  PRIMARY KEY (pmu, week_of)
);
