import "dotenv/config";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

export function openDatabase(filename = process.env.DB_PATH ?? "data/real-estate-high.sqlite"): Database.Database {
  if (filename !== ":memory:") {
    fs.mkdirSync(path.dirname(path.resolve(filename)), { recursive: true });
  }
  const db = new Database(filename);
  db.pragma("foreign_keys = ON");
  db.pragma("journal_mode = WAL");
  return db;
}

export function migrateDatabase(
  db: Database.Database,
  migrationsDir = path.resolve(process.cwd(), "migrations"),
): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);
  const applied = db.prepare("SELECT name FROM schema_migrations").all() as Array<{ name: string }>;
  const known = new Set(applied.map((row) => row.name));
  const migrations = fs.readdirSync(migrationsDir).filter((name) => name.endsWith(".sql")).sort();

  for (const name of migrations) {
    if (known.has(name)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, name), "utf8");
    const apply = db.transaction(() => {
      db.exec(sql);
      db.prepare("INSERT INTO schema_migrations (name) VALUES (?)").run(name);
    });
    apply();
  }
}
