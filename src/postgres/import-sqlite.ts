import "dotenv/config";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import type { Pool } from "pg";
import { closeDatabase, inTransaction, migrateDatabase, openDatabase } from "./db";

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  full_name: string;
  role: string;
  created_at: string;
}

interface LeadRow {
  id: string;
  full_name: string;
  normalized_name: string;
  email: string | null;
  normalized_email: string | null;
  phone: string | null;
  normalized_phone: string | null;
  source: string;
  property_type: string;
  preferred_area: string | null;
  normalized_area: string | null;
  postal_code: string | null;
  budget_min: bigint | null;
  budget_max: bigint | null;
  notes: string;
  stage: string;
  assigned_to: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

interface HistoryRow {
  id: string;
  lead_id: string;
  from_stage: string | null;
  to_stage: string;
  changed_by: string;
  note: string;
  changed_at: string;
}

function toPostgresTimestamp(value: string): string {
  const timestamp = new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
  if (Number.isNaN(timestamp.getTime())) {
    throw new Error(`Invalid SQLite timestamp encountered during import: ${value}`);
  }
  return timestamp.toISOString();
}

export async function importSQLiteDatabase(
  pool: Pool,
  sourcePath = process.env.SQLITE_DB_PATH ?? "data/real-estate-high.sqlite",
): Promise<{ users: number; leads: number; history: number }> {
  const sqlitePath = path.resolve(sourcePath);
  if (!fs.existsSync(sqlitePath)) {
    throw new Error(`SQLite database not found: ${sqlitePath}. Set SQLITE_DB_PATH to the existing database file.`);
  }

  const sqlite = new Database(sqlitePath, { readonly: true, fileMustExist: true });
  try {
    await migrateDatabase(pool);
    const users = sqlite.prepare(
      "SELECT id, email, password_hash, full_name, role, created_at FROM users ORDER BY created_at, id",
    ).all() as UserRow[];
    const leads = sqlite.prepare(`
      SELECT id, full_name, normalized_name, email, normalized_email, phone, normalized_phone,
        source, property_type, preferred_area, normalized_area, postal_code, budget_min, budget_max,
        notes, stage, assigned_to, created_by, created_at, updated_at
      FROM leads ORDER BY created_at, id
    `).safeIntegers().all() as LeadRow[];
    const history = sqlite.prepare(`
      SELECT id, lead_id, from_stage, to_stage, changed_by, note, changed_at
      FROM lead_stage_history ORDER BY rowid
    `).all() as HistoryRow[];

    await inTransaction(pool, async (client) => {
      const destinationCounts = await client.query<{
        users: string;
        leads: string;
        history: string;
      }>(`
        SELECT
          (SELECT COUNT(*) FROM users)::text AS users,
          (SELECT COUNT(*) FROM leads)::text AS leads,
          (SELECT COUNT(*) FROM lead_stage_history)::text AS history
      `);
      const counts = destinationCounts.rows[0];
      if (!counts || Number(counts.users) + Number(counts.leads) + Number(counts.history) !== 0) {
        throw new Error("PostgreSQL tables are not empty. Import stopped to avoid overwriting existing data.");
      }

      for (const user of users) {
        await client.query(
          `INSERT INTO users (id, email, password_hash, full_name, role, created_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [user.id, user.email, user.password_hash, user.full_name, user.role, toPostgresTimestamp(user.created_at)],
        );
      }
      for (const lead of leads) {
        await client.query(
          `INSERT INTO leads (
            id, full_name, normalized_name, email, normalized_email, phone, normalized_phone,
            source, property_type, preferred_area, normalized_area, postal_code, budget_min,
            budget_max, notes, stage, assigned_to, created_by, created_at, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
            $17, $18, $19, $20
          )`,
          [
            lead.id,
            lead.full_name,
            lead.normalized_name,
            lead.email,
            lead.normalized_email,
            lead.phone,
            lead.normalized_phone,
            lead.source,
            lead.property_type,
            lead.preferred_area,
            lead.normalized_area,
            lead.postal_code,
            lead.budget_min === null ? null : lead.budget_min.toString(),
            lead.budget_max === null ? null : lead.budget_max.toString(),
            lead.notes,
            lead.stage,
            lead.assigned_to,
            lead.created_by,
            toPostgresTimestamp(lead.created_at),
            toPostgresTimestamp(lead.updated_at),
          ],
        );
      }
      for (const event of history) {
        await client.query(
          `INSERT INTO lead_stage_history (id, lead_id, from_stage, to_stage, changed_by, note, changed_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            event.id,
            event.lead_id,
            event.from_stage,
            event.to_stage,
            event.changed_by,
            event.note,
            toPostgresTimestamp(event.changed_at),
          ],
        );
      }
    });

    return { users: users.length, leads: leads.length, history: history.length };
  } finally {
    sqlite.close();
  }
}

async function main(): Promise<void> {
  const pool = openDatabase();
  try {
    const counts = await importSQLiteDatabase(pool);
    console.log(`Imported ${counts.users} users, ${counts.leads} leads, and ${counts.history} history records.`);
  } finally {
    await closeDatabase(pool);
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
