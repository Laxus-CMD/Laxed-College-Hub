-- Account copies are opt-in and independent of student_profiles.revision.
CREATE TABLE notebook_snapshots (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  doc_id text NOT NULL,
  title text NOT NULL,
  revision uuid NOT NULL,
  digest text NOT NULL,
  parts integer NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, doc_id)
);
CREATE TABLE notebook_parts (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  doc_id text NOT NULL,
  upload uuid NOT NULL,
  part integer NOT NULL,
  payload bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, doc_id, upload, part)
);
CREATE INDEX notebook_parts_cleanup ON notebook_parts(created_at);
