-- Seeing a notification (`seen_at`) now only clears the alert on the bell. It stays in the list until it is
-- dismissed with its cross button or "Clear all".
ALTER TABLE notifications ADD COLUMN dismissed_at TEXT;

-- Ones already seen had left the list, so they don't come back.
UPDATE notifications SET dismissed_at = seen_at WHERE seen_at IS NOT NULL;
