ALTER TABLE student_profiles ADD COLUMN workspace jsonb;
ALTER TABLE courses ADD COLUMN term_id text, ADD COLUMN syllabus jsonb;
ALTER TABLE tasks ADD COLUMN term_id text, ADD COLUMN study jsonb;
