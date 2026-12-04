CREATE TABLE IF NOT EXISTS recurring_rules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  frequency TEXT NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly', 'after_complete')),
  interval_value INTEGER NOT NULL DEFAULT 1 CHECK (interval_value >= 1),
  day_of_week INTEGER CHECK (day_of_week IS NULL OR (day_of_week >= 0 AND day_of_week <= 6)),
  day_of_month INTEGER CHECK (day_of_month IS NULL OR (day_of_month >= 1 AND day_of_month <= 31)),
  next_run_at TEXT,
  last_run_at TEXT,
  source_item_id TEXT REFERENCES items(id) ON DELETE SET NULL,
  title_template TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'task',
  status_id TEXT NOT NULL DEFAULT 'backlog' REFERENCES statuses(id),
  priority INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL DEFAULT '',
  checklist_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recurring_next_run ON recurring_rules(enabled, next_run_at);
CREATE INDEX IF NOT EXISTS idx_recurring_source_item ON recurring_rules(source_item_id);

CREATE TABLE IF NOT EXISTS agent_change_snapshots (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  item_key TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  verb TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT,
  rolled_back_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_agent_changes_created ON agent_change_snapshots(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_changes_item ON agent_change_snapshots(item_id, created_at DESC);

CREATE TABLE automation_rules_v13 (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  trigger TEXT NOT NULL CHECK (trigger IN ('item.created','item.status_changed','item.field_changed','schedule.due_soon','schedule.stale')),
  condition TEXT NOT NULL DEFAULT '{}',
  actions TEXT NOT NULL DEFAULT '[]',
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
INSERT INTO automation_rules_v13 (id, name, enabled, trigger, condition, actions, position, created_at, updated_at)
SELECT id, name, enabled, trigger, condition, actions, position, created_at, updated_at FROM automation_rules;
DROP TABLE automation_rules;
ALTER TABLE automation_rules_v13 RENAME TO automation_rules;
CREATE INDEX IF NOT EXISTS idx_automation_rules_enabled ON automation_rules(enabled, position);

UPDATE meta SET value='13' WHERE key='schema_version';
