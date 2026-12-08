ALTER TABLE items ADD COLUMN start_date TEXT;

CREATE INDEX IF NOT EXISTS idx_items_start_date ON items(start_date);

CREATE TABLE IF NOT EXISTS roadmaps (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('board', 'timeline')),
  category TEXT NOT NULL DEFAULT '默认',
  description TEXT NOT NULL DEFAULT '',
  config_json TEXT NOT NULL DEFAULT '{}',
  auto_rule_json TEXT,
  rank INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_roadmaps_category_rank
  ON roadmaps(archived_at, category, rank, updated_at DESC);

CREATE TABLE IF NOT EXISTS roadmap_items (
  roadmap_id TEXT NOT NULL REFERENCES roadmaps(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  added_at TEXT NOT NULL,
  PRIMARY KEY (roadmap_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_roadmap_items_item
  ON roadmap_items(item_id);

UPDATE meta SET value='18' WHERE key='schema_version';
