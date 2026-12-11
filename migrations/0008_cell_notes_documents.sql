-- A PMU's private comments on single cells. Only the PMU's own login is ever sent them.
CREATE TABLE cell_notes (
  pmu TEXT NOT NULL,
  week_of TEXT NOT NULL,
  row_id TEXT NOT NULL,
  cell TEXT NOT NULL,
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (pmu, week_of, row_id, cell)
);
-- Files attached to cells. The file itself is kept in pieces, as one D1 value can't hold more than 2 MB.
CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  pmu TEXT NOT NULL,
  week_of TEXT NOT NULL,
  row_id TEXT NOT NULL,
  cell TEXT NOT NULL,
  name TEXT NOT NULL,
  size INTEGER NOT NULL,
  uploaded_at TEXT NOT NULL
);
CREATE INDEX documents_by_cell ON documents (pmu, week_of, row_id, cell);
CREATE TABLE document_parts (
  document_id TEXT NOT NULL,
  part INTEGER NOT NULL,
  -- Base64 of this piece of the file.
  data TEXT NOT NULL,
  PRIMARY KEY (document_id, part)
);
