CREATE TABLE IF NOT EXISTS workspace_links (
  id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL CHECK (source_type IN ('project', 'item')),
  source_project_id TEXT NOT NULL,
  source_item_key TEXT NOT NULL DEFAULT '',
  target_type TEXT NOT NULL CHECK (target_type IN ('project', 'item')),
  target_project_id TEXT NOT NULL,
  target_item_key TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL CHECK (kind IN ('blocks', 'relates_to', 'duplicates', 'project_depends')),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (source_type, source_project_id, source_item_key, target_type, target_project_id, target_item_key, kind)
);
CREATE INDEX IF NOT EXISTS idx_workspace_links_source ON workspace_links(source_project_id, source_item_key);
CREATE INDEX IF NOT EXISTS idx_workspace_links_target ON workspace_links(target_project_id, target_item_key);
