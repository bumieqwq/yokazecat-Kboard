CREATE TABLE IF NOT EXISTS item_relations (
  id TEXT PRIMARY KEY,
  source_item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  target_item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('blocks', 'relates_to', 'duplicates')),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  CHECK (source_item_id != target_item_id),
  UNIQUE (source_item_id, target_item_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_item_relations_source ON item_relations(source_item_id);
CREATE INDEX IF NOT EXISTS idx_item_relations_target ON item_relations(target_item_id);

UPDATE meta SET value='15' WHERE key='schema_version';
