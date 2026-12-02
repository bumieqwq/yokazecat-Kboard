CREATE TABLE custom_fields (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  key TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('text','number','select','date')),
  options TEXT NOT NULL DEFAULT '[]',
  required INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE item_field_values (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  field_id TEXT NOT NULL REFERENCES custom_fields(id) ON DELETE CASCADE,
  value TEXT,
  number_value REAL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (item_id, field_id)
);
CREATE INDEX idx_item_field_values_field ON item_field_values(field_id, number_value);
CREATE TABLE automation_rules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  trigger TEXT NOT NULL CHECK (trigger IN ('item.created','item.status_changed','item.field_changed')),
  condition TEXT NOT NULL DEFAULT '{}',
  actions TEXT NOT NULL DEFAULT '[]',
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_automation_rules_enabled ON automation_rules(enabled, position);
CREATE TABLE item_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL DEFAULT 'task',
  title_pattern TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  field_values TEXT NOT NULL DEFAULT '{}',
  label_names TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
UPDATE meta SET value='10' WHERE key='schema_version';
