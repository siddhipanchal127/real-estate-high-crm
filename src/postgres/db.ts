import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { Pool, type PoolClient } from "pg";

const MIGRATION_LOCK_ID = 719204681;

export function openDatabase(connectionString = process.env.DATABASE_URL): Pool {
  if (!connectionString) {
    throw new Error("DATABASE_URL must be set to connect to PostgreSQL");
  }
  return new Pool({
    connectionString,
    max: 5,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
  });
}

export async function closeDatabase(pool: Pool): Promise<void> {
  await pool.end();
}

export async function inTransaction<T>(
  pool: Pool,
  operation: (client: PoolClient) => Promise<T>,
  isolationLevel: "READ COMMITTED" | "SERIALIZABLE" = "READ COMMITTED",
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query(`BEGIN ISOLATION LEVEL ${isolationLevel}`);
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Failed to roll back PostgreSQL transaction", rollbackError);
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function migrateDatabase(
  pool: Pool,
  migrationsDir = path.resolve(process.cwd(), "migrations", "postgres"),
): Promise<void> {
  const migrations = fs.readdirSync(migrationsDir).filter((name) => name.endsWith(".sql")).sort();

  for (const name of migrations) {
    const sql = fs.readFileSync(path.join(migrationsDir, name), "utf8");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock($1)", [MIGRATION_LOCK_ID]);
      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          name TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `);
      const applied = await client.query<{ name: string }>(
        "SELECT name FROM schema_migrations WHERE name = $1",
        [name],
      );
      if (applied.rowCount) {
        await client.query("COMMIT");
        continue;
      }

      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
      await client.query("COMMIT");
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Failed to roll back PostgreSQL migration", rollbackError);
      }
      throw error;
    } finally {
      client.release();
    }
  }
}
