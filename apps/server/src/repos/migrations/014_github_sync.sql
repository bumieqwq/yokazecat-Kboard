CREATE TABLE IF NOT EXISTS github_sync_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 0,
  owner TEXT NOT NULL DEFAULT '',
  repo TEXT NOT NULL DEFAULT '',
  api_base_url TEXT NOT NULL DEFAULT 'https://api.github.com',
  token_encrypted TEXT NOT NULL DEFAULT '',
  token_hint TEXT NOT NULL DEFAULT '',
  last_synced_at TEXT,
  last_error TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS github_item_links (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  github_number INTEGER NOT NULL UNIQUE,
  github_kind TEXT NOT NULL CHECK (github_kind IN ('issue', 'pr')),
  github_state TEXT NOT NULL CHECK (github_state IN ('open', 'closed', 'merged')),
  github_url TEXT NOT NULL,
  github_title TEXT NOT NULL DEFAULT '',
  github_updated_at TEXT,
  last_synced_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_github_links_item ON github_item_links(item_id);

CREATE TABLE IF NOT EXISTS github_sync_logs (
  id TEXT PRIMARY KEY,
  direction TEXT NOT NULL CHECK (direction IN ('pull', 'push', 'full')),
  status TEXT NOT NULL CHECK (status IN ('ok', 'error')),
  pulled_count INTEGER NOT NULL DEFAULT 0,
  created_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  pushed_count INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_github_logs_created ON github_sync_logs(created_at DESC);

UPDATE meta SET value='14' WHERE key='schema_version';
