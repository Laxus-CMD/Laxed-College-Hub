-- Deadline reminders that go out as one combined push remember which group they belong to, so a retry keeps the group together
-- instead of rebuilding it from whatever happens to be claimed. Additive only.
ALTER TABLE notification_jobs ADD COLUMN batch_id uuid;
CREATE INDEX notification_jobs_batch_idx ON notification_jobs (batch_id) WHERE batch_id IS NOT NULL;
