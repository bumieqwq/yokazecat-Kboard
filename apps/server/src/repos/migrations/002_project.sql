CREATE TABLE statuses (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('backlog','unstarted','started','completed','canceled')),
  color TEXT NOT NULL,
  position REAL NOT NULL,
  wip_limit INTEGER,
  is_default INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE items (
  id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL,
  key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('bug','task','feature','story','chore','spike','doc')),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  body TEXT NOT NULL DEFAULT '',
  status_id TEXT NOT NULL REFERENCES statuses(id),
  priority INTEGER NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 4),
  due_date TEXT,
  estimate_pts REAL,
  rank TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  closed_at TEXT,
  archived_at TEXT,
  UNIQUE(status_id, rank),
  UNIQUE(seq)
);
CREATE INDEX idx_items_board ON items(status_id, rank);
CREATE INDEX idx_items_due ON items(due_date) WHERE closed_at IS NULL;
CREATE TABLE counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
CREATE TABLE sprints (id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE releases (id TEXT PRIMARY KEY, name TEXT NOT NULL);
INSERT INTO statuses(id,name,category,color,position,is_default) VALUES
  ('backlog','待排期','backlog','#8A8F98',0,1),
  ('unstarted','待开始','unstarted','#5B8DEF',1,1),
  ('started','进行中','started','#E5A23B',2,1),
  ('completed','已完成','completed','#43A779',3,1);
INSERT INTO counters(name,value) VALUES ('item_seq',0);
UPDATE meta SET value='2' WHERE key='schema_version';
