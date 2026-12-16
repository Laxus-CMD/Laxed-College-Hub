-- Separate from 015_workspaces.sql, which shipped in PR #32 without these columns.
-- A database that has run 015 never runs it again, so they cannot be added there.
-- 016 is left for the Notebook branch (016_notebook_snapshots.sql).
ALTER TABLE courses ADD COLUMN syllabus jsonb;
ALTER TABLE tasks ADD COLUMN study jsonb;
