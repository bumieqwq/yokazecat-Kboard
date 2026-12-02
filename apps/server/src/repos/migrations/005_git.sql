CREATE TABLE git_refs (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  sha TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('commit','branch')),
  title TEXT NOT NULL,
  author TEXT,
  committed_at TEXT NOT NULL,
  branch TEXT,
  source TEXT NOT NULL DEFAULT 'auto',
  UNIQUE (item_id, sha)
);
CREATE INDEX idx_git_refs_item ON git_refs(item_id, committed_at);
CREATE TABLE git_sync_state (
  repo_path TEXT PRIMARY KEY,
  last_sha TEXT,
  synced_at TEXT
);
UPDATE meta SET value='5' WHERE key='schema_version';
