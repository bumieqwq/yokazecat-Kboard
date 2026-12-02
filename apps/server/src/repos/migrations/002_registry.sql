CREATE TABLE mcp_tokens (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  secret_hash TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('read','write','admin')),
  projects TEXT NOT NULL DEFAULT '*',
  created_at TEXT NOT NULL,
  expires_at TEXT,
  last_used_at TEXT,
  use_count INTEGER NOT NULL DEFAULT 0,
  revoked_at TEXT
);
CREATE UNIQUE INDEX idx_mcp_tokens_name ON mcp_tokens(name);
CREATE TABLE mcp_audit (
  id TEXT PRIMARY KEY,
  token_id TEXT,
  tool TEXT NOT NULL,
  action TEXT,
  project_id TEXT,
  target TEXT,
  ok INTEGER NOT NULL,
  error_code TEXT,
  duration_ms INTEGER NOT NULL,
  params TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_mcp_audit_time ON mcp_audit(created_at);
