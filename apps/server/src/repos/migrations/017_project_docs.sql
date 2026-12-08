CREATE TABLE IF NOT EXISTS project_docs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'note' CHECK (category IN ('spec', 'adr', 'note', 'retro')),
  module_id TEXT REFERENCES modules(id) ON DELETE SET NULL,
  body TEXT NOT NULL DEFAULT '',
  pinned INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_project_docs_active
  ON project_docs(pinned DESC, updated_at DESC)
  WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_project_docs_module
  ON project_docs(module_id)
  WHERE archived_at IS NULL;

CREATE VIRTUAL TABLE IF NOT EXISTS project_docs_fts USING fts5(
  title, body,
  content='project_docs', content_rowid='rowid',
  tokenize='trigram'
);

CREATE TRIGGER IF NOT EXISTS project_docs_fts_ai AFTER INSERT ON project_docs BEGIN
  INSERT INTO project_docs_fts(rowid, title, body) VALUES (new.rowid, new.title, new.body);
END;

CREATE TRIGGER IF NOT EXISTS project_docs_fts_ad AFTER DELETE ON project_docs BEGIN
  INSERT INTO project_docs_fts(project_docs_fts, rowid, title, body) VALUES ('delete', old.rowid, old.title, old.body);
END;

CREATE TRIGGER IF NOT EXISTS project_docs_fts_au AFTER UPDATE OF title, body ON project_docs BEGIN
  INSERT INTO project_docs_fts(project_docs_fts, rowid, title, body) VALUES ('delete', old.rowid, old.title, old.body);
  INSERT INTO project_docs_fts(rowid, title, body) VALUES (new.rowid, new.title, new.body);
END;

CREATE TABLE IF NOT EXISTS doc_item_links (
  doc_id TEXT NOT NULL REFERENCES project_docs(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (doc_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_doc_item_links_item ON doc_item_links(item_id);

CREATE TABLE IF NOT EXISTS doc_attachments (
  id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL REFERENCES project_docs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_doc_attachments_doc ON doc_attachments(doc_id);

UPDATE meta SET value='17' WHERE key='schema_version';
