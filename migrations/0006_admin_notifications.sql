-- The super admin has notifications too: what the PMUs comment. `audience` says whose bell a row belongs to,
-- while `pmu` stays the sheet it is about.
ALTER TABLE notifications ADD COLUMN audience TEXT NOT NULL DEFAULT 'pmu';
CREATE INDEX notifications_audience ON notifications (audience, seen_at, created_at);
