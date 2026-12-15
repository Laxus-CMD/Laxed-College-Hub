ALTER TABLE student_profiles ADD COLUMN workspace jsonb;
ALTER TABLE courses ADD COLUMN term_id text;
ALTER TABLE tasks ADD COLUMN term_id text;
