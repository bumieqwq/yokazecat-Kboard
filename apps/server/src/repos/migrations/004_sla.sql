ALTER TABLE items ADD COLUMN severity INTEGER
  CHECK (severity IS NULL OR severity BETWEEN 1 AND 4);
ALTER TABLE items ADD COLUMN sla_response_due TEXT;
ALTER TABLE items ADD COLUMN sla_resolve_due TEXT;
ALTER TABLE items ADD COLUMN first_response_at TEXT;

CREATE TABLE sla_policies (
  severity INTEGER PRIMARY KEY CHECK (severity BETWEEN 1 AND 4),
  response_minutes INTEGER NOT NULL,
  resolve_minutes INTEGER NOT NULL
);
INSERT INTO sla_policies(severity,response_minutes,resolve_minutes) VALUES
  (1,240,1440),(2,480,4320),(3,1440,10080),(4,4320,20160);
UPDATE meta SET value='4' WHERE key='schema_version';
