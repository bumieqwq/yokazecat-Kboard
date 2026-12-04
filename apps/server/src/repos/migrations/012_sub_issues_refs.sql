ALTER TABLE items ADD COLUMN parent_id TEXT REFERENCES items(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_items_parent ON items(parent_id);

CREATE TABLE IF NOT EXISTS item_references (
  source_item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  target_item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('body', 'comment')),
  source_comment_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  PRIMARY KEY (source_item_id, target_item_id, source_kind, source_comment_id)
);
CREATE INDEX IF NOT EXISTS idx_item_refs_target ON item_references(target_item_id);
CREATE INDEX IF NOT EXISTS idx_item_refs_source ON item_references(source_item_id);

UPDATE meta SET value='12' WHERE key='schema_version';
