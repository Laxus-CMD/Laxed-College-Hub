-- The reminder queue, per-device delivery records and the in-app inbox. Additive only.
-- Source ids (a class, a task) are the student's own and only unique per student, so they are not foreign keys:
-- the reminders are derived from the saved data and can always be worked out again.

CREATE TABLE notification_jobs (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  category       text NOT NULL CHECK (category IN ('class', 'assignment', 'task', 'overdue', 'pomodoro', 'briefing', 'weekly', 'system')),
  source_kind    text NOT NULL CHECK (source_kind IN ('class', 'task', 'pomodoro', 'day', 'announcement')),
  source_id      text NOT NULL CHECK (char_length(source_id) <= 200),
  -- When the thing happens (class start, task due, day), as text. Part of the reminder's identity.
  occurrence     text NOT NULL CHECK (char_length(occurrence) <= 64),
  -- Same reminder, same key, per student. Importing twice, saving twice or two tabs can never make a second job.
  dedupe_key     text NOT NULL CHECK (char_length(dedupe_key) <= 400),
  -- When it was meant to go out, and when to try next (later after a deferral or a retry).
  due_at         timestamptz NOT NULL,
  run_at         timestamptz NOT NULL,
  -- After this it is no longer useful and is dropped, never sent late.
  expires_at     timestamptz NOT NULL,
  state          text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'processing', 'sent', 'retry', 'failed', 'cancelled', 'expired')),
  attempts       integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  -- While a dispatcher works on a job it holds the claim. If it dies the lease runs out and the job can be claimed again.
  -- Finishing a job only counts for the claim that started it.
  claim_id       uuid,
  lease_until    timestamptz,
  -- Which browser set a timer, so signing that browser out can cancel it.
  installation_id text CHECK (char_length(installation_id) <= 64),
  -- Newer change wins: a timer update with an older number than the stored one is ignored.
  source_version bigint NOT NULL DEFAULT 0,
  -- Ids and numbers only, never titles or names. The words are written when the reminder fires, from the saved data.
  payload        jsonb NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX notification_jobs_dedupe_key ON notification_jobs (user_id, dedupe_key);
-- The dispatcher looks for due work, for abandoned work, and for work that has run out of time.
CREATE INDEX notification_jobs_run_idx ON notification_jobs (run_at) WHERE state IN ('pending', 'retry');
CREATE INDEX notification_jobs_lease_idx ON notification_jobs (lease_until) WHERE state = 'processing';
CREATE INDEX notification_jobs_expiry_idx ON notification_jobs (expires_at) WHERE state IN ('pending', 'retry');
-- Re-planning one student's reminders, and cancelling those of a task that was finished or removed.
CREATE INDEX notification_jobs_user_idx ON notification_jobs (user_id, due_at) WHERE state IN ('pending', 'retry');
CREATE INDEX notification_jobs_source_idx ON notification_jobs (user_id, source_kind, source_id);
CREATE INDEX notification_jobs_cleanup_idx ON notification_jobs (updated_at) WHERE state IN ('sent', 'failed', 'cancelled', 'expired');

-- One row per device a job was sent to. One device accepting says nothing about the others.
CREATE TABLE notification_deliveries (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id          bigint NOT NULL REFERENCES notification_jobs (id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES push_subscriptions (id) ON DELETE SET NULL,
  state           text NOT NULL CHECK (state IN ('accepted', 'gone', 'retry', 'failed')),
  attempts        integer NOT NULL DEFAULT 1 CHECK (attempts >= 0),
  http_status     integer,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX notification_deliveries_job_sub_key ON notification_deliveries (job_id, subscription_id) WHERE subscription_id IS NOT NULL;

-- The inbox: what the student sees in the app. Written when a reminder fires, whether or not a device is subscribed.
CREATE TABLE notifications (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- Cleaning up old jobs must not erase the inbox.
  job_id       bigint REFERENCES notification_jobs (id) ON DELETE SET NULL,
  category     text NOT NULL CHECK (category IN ('class', 'assignment', 'task', 'overdue', 'pomodoro', 'briefing', 'weekly', 'system')),
  title        text NOT NULL CHECK (char_length(title) <= 120),
  body         text NOT NULL CHECK (char_length(body) <= 300),
  route        text NOT NULL CHECK (route IN ('overview', 'schedule', 'tasks', 'notifications')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  read_at      timestamptz,
  dismissed_at timestamptz
);
CREATE UNIQUE INDEX notifications_job_key ON notifications (job_id) WHERE job_id IS NOT NULL;
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC) WHERE dismissed_at IS NULL;
CREATE INDEX notifications_created_idx ON notifications (created_at);

-- Which students' reminders need working out again. A save marks the student dirty in the same transaction,
-- so a reminder plan that was lost or interrupted is repaired by the next dispatcher run.
CREATE TABLE notification_state (
  user_id              uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  dirty_since          timestamptz,
  last_materialized_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notification_state_dirty_idx ON notification_state (dirty_since) WHERE dirty_since IS NOT NULL;
CREATE INDEX notification_state_stale_idx ON notification_state (last_materialized_at);
