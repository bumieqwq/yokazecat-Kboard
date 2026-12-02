ALTER TABLE sprints ADD COLUMN status TEXT NOT NULL DEFAULT 'planned';
ALTER TABLE sprints ADD COLUMN start_date TEXT;
ALTER TABLE sprints ADD COLUMN end_date TEXT;
ALTER TABLE sprints ADD COLUMN created_at TEXT;

ALTER TABLE releases ADD COLUMN status TEXT NOT NULL DEFAULT 'planned';
ALTER TABLE releases ADD COLUMN target_date TEXT;
ALTER TABLE releases ADD COLUMN released_at TEXT;
ALTER TABLE releases ADD COLUMN created_at TEXT;

ALTER TABLE items ADD COLUMN sprint_id  TEXT REFERENCES sprints(id)  ON DELETE SET NULL;
ALTER TABLE items ADD COLUMN release_id TEXT REFERENCES releases(id) ON DELETE SET NULL;

CREATE INDEX idx_items_sprint  ON items(sprint_id);
CREATE INDEX idx_items_release ON items(release_id);
UPDATE meta SET value='6' WHERE key='schema_version';
