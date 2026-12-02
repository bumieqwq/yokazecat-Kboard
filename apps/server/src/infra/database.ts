import Database from "better-sqlite3";

export function openDatabase(filename: string): Database.Database {
  const database = new Database(filename);
  database.pragma("journal_mode = WAL");
  database.pragma("foreign_keys = ON");
  database.pragma("busy_timeout = 5000");
  return database;
}
