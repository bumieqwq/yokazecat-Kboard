ALTER TABLE sprints ADD COLUMN goal TEXT;
ALTER TABLE releases ADD COLUMN notes TEXT;

CREATE TABLE milestones (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  due_date TEXT,
  release_id TEXT REFERENCES releases(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','reached')),
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_milestones_name ON milestones(name);
CREATE INDEX idx_milestones_release ON milestones(release_id);
UPDATE meta SET value='9' WHERE key='schema_version';
