-- Operator switches and the last dispatcher run. Additive only.
-- Keys: 'paused' (true holds all sending), 'disabled_categories' (a list of categories held), 'last_run' (counts of the last run).
CREATE TABLE notification_controls (
  key        text PRIMARY KEY CHECK (key IN ('paused', 'disabled_categories', 'last_run')),
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
