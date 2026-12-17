-- The Notebook: pinned, archived and trashed notes, and the task or exam a note is for. All null means an
-- ordinary note, which is what every existing one is. task_id is a soft link, like session ids in the browser:
-- a note outlives its task, and the app shows the link only while the task exists.
-- 016 stays unused: it was drafted for notebook account copies, which did not ship.
ALTER TABLE notes ADD COLUMN pinned boolean;
ALTER TABLE notes ADD COLUMN archived_at timestamptz;
ALTER TABLE notes ADD COLUMN deleted_at timestamptz;
ALTER TABLE notes ADD COLUMN task_id text;
