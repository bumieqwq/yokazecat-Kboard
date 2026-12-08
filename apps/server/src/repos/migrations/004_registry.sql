CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL CHECK (category IN ('due_soon', 'overdue', 'sla', 'blocker', 'agent', 'automation')),
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'error', 'success')),
  project_id TEXT NOT NULL,
  project_name TEXT NOT NULL DEFAULT '',
  item_key TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  dedupe_key TEXT UNIQUE,
  read_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notifications_unread
  ON notifications(read_at, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_project
  ON notifications(project_id, created_at DESC);
