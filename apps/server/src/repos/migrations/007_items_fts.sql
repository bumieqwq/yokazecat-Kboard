CREATE VIRTUAL TABLE items_fts USING fts5(
  title, body,
  content='items', content_rowid='rowid',
  tokenize='trigram'
);
INSERT INTO items_fts(rowid,title,body) SELECT rowid,title,body FROM items;

CREATE TRIGGER items_fts_ai AFTER INSERT ON items BEGIN
  INSERT INTO items_fts(rowid,title,body) VALUES (new.rowid,new.title,new.body);
END;
CREATE TRIGGER items_fts_ad AFTER DELETE ON items BEGIN
  INSERT INTO items_fts(items_fts,rowid,title,body) VALUES ('delete',old.rowid,old.title,old.body);
END;
CREATE TRIGGER items_fts_au AFTER UPDATE OF title,body ON items BEGIN
  INSERT INTO items_fts(items_fts,rowid,title,body) VALUES ('delete',old.rowid,old.title,old.body);
  INSERT INTO items_fts(rowid,title,body) VALUES (new.rowid,new.title,new.body);
END;
UPDATE meta SET value='7' WHERE key='schema_version';
