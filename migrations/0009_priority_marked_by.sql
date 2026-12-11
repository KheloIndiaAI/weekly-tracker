-- A PMU's own login can now star tasks too. Who starred each one is kept, as a PMU can't take off the super admin's
-- stars. Every star made before this was the super admin's.
ALTER TABLE priorities ADD COLUMN marked_by TEXT NOT NULL DEFAULT 'admin';
