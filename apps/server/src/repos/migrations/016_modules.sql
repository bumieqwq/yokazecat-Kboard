CREATE TABLE IF NOT EXISTS modules (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES modules(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  rank TEXT NOT NULL,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_modules_parent_rank
  ON modules(parent_id, rank)
  WHERE archived_at IS NULL;

ALTER TABLE items ADD COLUMN module_id TEXT REFERENCES modules(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_items_module
  ON items(module_id)
  WHERE archived_at IS NULL;

UPDATE meta SET value='16' WHERE key='schema_version';
