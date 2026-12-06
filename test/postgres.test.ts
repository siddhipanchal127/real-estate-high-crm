import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { after, before, beforeEach, test } from "node:test";
import { Pool } from "pg";
import request from "supertest";
import { openDatabase as openSqliteDatabase, migrateDatabase as migrateSqliteDatabase } from "../src/db";
import { seedDatabase as seedSqliteDatabase } from "../src/services/seed";
import { createApp } from "../src/postgres/app";
import { migrateDatabase } from "../src/postgres/db";
import { importSQLiteDatabase } from "../src/postgres/import-sqlite";
import { bootstrapAdmin, seedDatabase } from "../src/postgres/services";

const jwtSecret = "test-only-secret-that-is-long-enough-to-pass-validation";
let database: PGlite;
let socketServer: PGLiteSocketServer;
let pool: Pool;
let app: ReturnType<typeof createApp>;
let adminToken: string;
let agentToken: string;
let managerId: string;
let agentId: string;

async function login(email: string): Promise<string> {
  const response = await request(app)
    .post("/api/auth/login")
    .send({ email, password: "DemoPass123!" });
  assert.equal(response.status, 200);
  return response.body.token as string;
}

before(async () => {
  database = new PGlite();
  await database.waitReady;
  socketServer = new PGLiteSocketServer({
    db: database,
    port: 0,
    host: "127.0.0.1",
    maxConnections: 5,
  });
  await socketServer.start();
  const [host, port] = socketServer.getServerConn().split(":");
  pool = new Pool({
    connectionString: `postgresql://postgres@${host}:${port}/postgres?sslmode=disable`,
    max: 5,
  });
  await migrateDatabase(pool);
  await migrateDatabase(pool);
  await bootstrapAdmin(pool, {
    name: "Riya Shah",
    email: "admin@realestatehigh.test",
    password: "DemoPass123!",
  });
  await seedDatabase(pool);
  app = createApp(pool, jwtSecret);
});

after(async () => {
  if (pool) await pool.end();
  if (socketServer) await socketServer.stop();
  if (database) await database.close();
});

beforeEach(async () => {
  await pool.query("DELETE FROM lead_stage_history");
  await pool.query("DELETE FROM leads");
  const admin = await pool.query<{ id: string }>("SELECT id FROM users WHERE role = 'admin'");
  managerId = (await pool.query<{ id: string }>("SELECT id FROM users WHERE role = 'manager'")).rows[0]!.id;
  agentId = (await pool.query<{ id: string }>("SELECT id FROM users WHERE role = 'agent'")).rows[0]!.id;
  await pool.query(
    `INSERT INTO leads (
      id, full_name, normalized_name, email, normalized_email, phone, normalized_phone,
      source, property_type, preferred_area, normalized_area, stage, assigned_to, created_by
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [
      "fixture-lead",
      "Mira Kapoor",
      "mira kapoor",
      "mira@example.test",
      "mira@example.test",
      "+91 98765 43210",
      "919876543210",
      "website",
      "rental",
      "Bandra",
      "bandra",
      "new",
      agentId,
      admin.rows[0]!.id,
    ],
  );
  await pool.query(
    `INSERT INTO lead_stage_history (id, lead_id, from_stage, to_stage, changed_by, note)
     VALUES ('fixture-history', 'fixture-lead', NULL, 'new', $1, 'Lead created')`,
    [admin.rows[0]!.id],
  );
  adminToken = await login("admin@realestatehigh.test");
  agentToken = await login("agent@realestatehigh.test");
});

const validLead = {
  fullName: "Nisha Rao",
  email: "nisha@example.test",
  source: "website",
  propertyType: "rental",
  preferredArea: "Bandra West",
};

test("keeps health, authentication, and validation behavior", async () => {
  const health = await request(app).get("/api/health");
  assert.equal(health.status, 200);

  const unauthenticated = await request(app).get("/api/leads");
  assert.equal(unauthenticated.status, 401);

  const malformed = await request(app)
    .post("/api/leads")
    .set("Authorization", `Bearer ${adminToken}`)
    .set("Content-Type", "application/json")
    .send('{"broken":');
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.error, "Malformed JSON body");

  const invalid = await request(app)
    .post("/api/leads")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ ...validLead, budgetMin: 70000, budgetMax: 60000 });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error, "Validation failed");

  const unsafeBudget = await request(app)
    .post("/api/leads")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ ...validLead, email: "budget@example.test", budgetMin: 9007199254740992 });
  assert.equal(unsafeBudget.status, 400);

  const largeBudget = await request(app)
    .post("/api/leads")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({
      ...validLead,
      email: "large-budget@example.test",
      budgetMin: 2_500_000_000,
      budgetMax: 3_000_000_000,
    });
  assert.equal(largeBudget.status, 201);
  const lead = await request(app)
    .get(`/api/leads/${largeBudget.body.id}`)
    .set("Authorization", `Bearer ${adminToken}`);
  assert.equal(lead.body.lead.budgetMin, 2_500_000_000);
  assert.equal(typeof lead.body.lead.budgetMin, "number");
  assert.match(lead.body.lead.createdAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
});

test("deduplicates email, phone, and fallback matches under concurrent requests", async () => {
  const byEmail = await request(app)
    .post("/api/leads")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ ...validLead, email: "  MIRA@EXAMPLE.TEST " });
  assert.equal(byEmail.status, 409);
  assert.equal(byEmail.body.duplicateOf.id, "fixture-lead");
  assert.equal(byEmail.body.duplicateOf.matchReason, "email");

  const byPhone = await request(app)
    .post("/api/leads")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({
      fullName: "Different Name",
      phone: "+91 (98765) 43210",
      source: "phone",
      propertyType: "rental",
    });
  assert.equal(byPhone.status, 409);
  assert.equal(byPhone.body.duplicateOf.matchReason, "phone");

  const fallback = {
    fullName: "A  Person",
    preferredArea: "Powai East",
    source: "referral",
    propertyType: "resale",
  };
  assert.equal((await request(app)
    .post("/api/leads")
    .set("Authorization", `Bearer ${adminToken}`)
    .send(fallback)).status, 201);
  const duplicateFallback = await request(app)
    .post("/api/leads")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ ...fallback, fullName: " a person ", preferredArea: " POWAI   EAST " });
  assert.equal(duplicateFallback.status, 409);
  assert.equal(duplicateFallback.body.duplicateOf.matchReason, "name_area_property_type");

  const concurrentLead = { ...validLead, email: "concurrent@example.test" };
  const concurrent = await Promise.all([
    request(app).post("/api/leads").set("Authorization", `Bearer ${adminToken}`).send(concurrentLead),
    request(app).post("/api/leads").set("Authorization", `Bearer ${adminToken}`).send(concurrentLead),
  ]);
  assert.deepEqual(concurrent.map((response) => response.status).sort(), [201, 409]);
  const count = await pool.query<{ count: string }>(
    "SELECT COUNT(*) AS count FROM leads WHERE normalized_email = $1",
    ["concurrent@example.test"],
  );
  assert.equal(Number(count.rows[0]!.count), 1);
});

test("preserves role-based visibility and administrator-only user creation", async () => {
  const created = await request(app)
    .post("/api/leads")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ ...validLead, email: "another@example.test", assignedTo: managerId });
  assert.equal(created.status, 201);

  const agentLeads = await request(app)
    .get("/api/leads")
    .set("Authorization", `Bearer ${agentToken}`);
  assert.deepEqual(agentLeads.body.leads.map((lead: { id: string }) => lead.id), ["fixture-lead"]);

  const hiddenDuplicate = await request(app)
    .post("/api/leads")
    .set("Authorization", `Bearer ${agentToken}`)
    .send({ ...validLead, email: "another@example.test" });
  assert.equal(hiddenDuplicate.status, 409);
  assert.equal(hiddenDuplicate.body.duplicateOf.matchReason, "email");
  assert.equal(hiddenDuplicate.body.duplicateOf.id, undefined);

  const forbidden = await request(app)
    .post("/api/users")
    .set("Authorization", `Bearer ${agentToken}`)
    .send({
      fullName: "New Agent",
      email: "new@example.test",
      password: "SafePassword123!",
      role: "agent",
    });
  assert.equal(forbidden.status, 403);

  const user = await request(app)
    .post("/api/users")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({
      fullName: "New Agent",
      email: "new@example.test",
      password: "SafePassword123!",
      role: "agent",
    });
  assert.equal(user.status, 201);
  const stored = await pool.query<{ password_hash: string }>(
    "SELECT password_hash FROM users WHERE email = $1",
    ["new@example.test"],
  );
  assert.notEqual(stored.rows[0]!.password_hash, "SafePassword123!");
});

test("updates stages atomically and serializes concurrent stage changes", async () => {
  const [first, second] = await Promise.all([
    request(app)
      .patch("/api/leads/fixture-lead/stage")
      .set("Authorization", `Bearer ${agentToken}`)
      .send({ stage: "contacted", note: "First call completed" }),
    request(app)
      .patch("/api/leads/fixture-lead/stage")
      .set("Authorization", `Bearer ${agentToken}`)
      .send({ stage: "contacted", note: "Repeated concurrent request" }),
  ]);
  assert.deepEqual([first.status, second.status].sort(), [200, 409]);

  const history = await request(app)
    .get("/api/leads/fixture-lead/history")
    .set("Authorization", `Bearer ${agentToken}`);
  assert.equal(history.status, 200);
  assert.equal(history.body.history.length, 2);
  assert.equal(history.body.history[1].toStage, "contacted");

  const invalidMove = await request(app)
    .patch("/api/leads/fixture-lead/stage")
    .set("Authorization", `Bearer ${agentToken}`)
    .send({ stage: "won" });
  assert.equal(invalidMove.status, 409);
});

test("keeps admin bootstrap and seed operations idempotent", async () => {
  assert.equal(await bootstrapAdmin(pool, {
    name: "Replacement",
    email: "replacement@example.test",
    password: "Another-unique-passphrase-2026",
  }), false);
  const before = await pool.query<{ count: string }>("SELECT COUNT(*) AS count FROM users");
  await seedDatabase(pool);
  const after = await pool.query<{ count: string }>("SELECT COUNT(*) AS count FROM users");
  assert.equal(after.rows[0]!.count, before.rows[0]!.count);
});

test("imports an existing SQLite database without losing users, leads, or history", async () => {
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "real-estate-high-import-"));
  const sqlitePath = path.join(tempDirectory, "source.sqlite");
  const sqlite = openSqliteDatabase(sqlitePath);
  let targetDatabase: PGlite | undefined;
  let targetServer: PGLiteSocketServer | undefined;
  let targetPool: Pool | undefined;
  try {
    migrateSqliteDatabase(sqlite, path.resolve(process.cwd(), "migrations"));
    seedSqliteDatabase(sqlite);
    sqlite.close();

    targetDatabase = new PGlite();
    await targetDatabase.waitReady;
    targetServer = new PGLiteSocketServer({
      db: targetDatabase,
      port: 0,
      host: "127.0.0.1",
      maxConnections: 3,
    });
    await targetServer.start();
    const [host, port] = targetServer.getServerConn().split(":");
    targetPool = new Pool({
      connectionString: `postgresql://postgres@${host}:${port}/postgres?sslmode=disable`,
      max: 3,
    });

    const imported = await importSQLiteDatabase(targetPool, sqlitePath);
    assert.deepEqual(imported, { users: 3, leads: 2, history: 4 });

    const counts = await targetPool.query<{ users: string; leads: string; history: string }>(`
      SELECT
        (SELECT COUNT(*) FROM users)::text AS users,
        (SELECT COUNT(*) FROM leads)::text AS leads,
        (SELECT COUNT(*) FROM lead_stage_history)::text AS history
    `);
    assert.deepEqual(counts.rows[0], { users: "3", leads: "2", history: "4" });

    const importedAdmin = await targetPool.query<{ email: string; password_hash: string }>(
      "SELECT email, password_hash FROM users WHERE role = 'admin'",
    );
    assert.equal(importedAdmin.rows[0]!.email, "admin@realestatehigh.test");
    assert.ok(importedAdmin.rows[0]!.password_hash.startsWith("$2"));
  } finally {
    if (sqlite.open) sqlite.close();
    if (targetPool) await targetPool.end();
    if (targetServer) await targetServer.stop();
    if (targetDatabase) await targetDatabase.close();
    fs.rmSync(tempDirectory, { recursive: true, force: true });
  }
});
