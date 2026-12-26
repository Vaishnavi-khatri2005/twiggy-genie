import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function openDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ":memory:") {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(dbPath);
  if (dbPath !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL;");
  }
  db.exec("PRAGMA foreign_keys = ON;");
  runMigrations(db);
  return db;
}

export function runMigrations(db: DatabaseSync): void {
  const localSchema = path.resolve(__dirname, "schema.sql");
  const fallbackSchema = path.resolve(__dirname, "../../src/db/schema.sql");
  const schemaPath = fs.existsSync(localSchema) ? localSchema : fallbackSchema;
  const sql = fs.readFileSync(schemaPath, "utf8");
  db.exec(sql);

  const existing = db
    .prepare("SELECT version FROM schema_migrations WHERE version = 1")
    .get() as { version: number } | undefined;

  if (!existing) {
    db.prepare(
      "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)"
    ).run(1, "001_initial_schema", new Date().toISOString());
  }
}
