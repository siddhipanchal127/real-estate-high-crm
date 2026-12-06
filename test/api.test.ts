import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import type Database from "better-sqlite3";
import { before, after, beforeEach, test } from "node:test";
import path from "node:path";
import request from "supertest";
import { createApp } from "../src/app";
import { openDatabase, migrateDatabase } from "../src/db";
import { seedDatabase } from "../src/services/seed";

const jwtSecret = "test-only-secret-that-is-long-enough-to-pass-validation";
let db: Database.Database;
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

before(() => {
  db = openDatabase(":memory:");
  migrateDatabase(db, path.resolve(process.cwd(), "migrations"));
  seedDatabase(db);
  app = createApp(db, jwtSecret);
});

after(() => db.close());

beforeEach(async () => {
  db.prepare("DELETE FROM lead_stage_history").run();
  db.prepare("DELETE FROM leads").run();
  const admin = db.prepare("SELECT id FROM users WHERE role = 'admin'").get() as { id: string };
  managerId = (db.prepare("SELECT id FROM users WHERE role = 'manager'").get() as { id: string }).id;
  agentId = (db.prepare("SELECT id FROM users WHERE role = 'agent'").get() as { id: string }).id;
  db.prepare(`
    INSERT INTO leads (
      id, full_name, normalized_name, email, normalized_email, phone, normalized_phone,
      source, property_type, preferred_area, normalized_area, stage, assigned_to, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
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
    admin.id,
  );
  db.prepare(`
    INSERT INTO lead_stage_history (id, lead_id, from_stage, to_stage, changed_by, note)
    VALUES ('fixture-history', 'fixture-lead', NULL, 'new', ?, 'Lead created')
  `).run(admin.id);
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

test("rejects unauthenticated lead access and invalid input", async () => {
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

  const unsupportedPasswordLength = await request(app)
    .post("/api/users")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({
      fullName: "Long Password User",
      email: "long-password@example.test",
      password: "A".repeat(73),
      role: "agent",
    });
  assert.equal(unsupportedPasswordLength.status, 400);
});

test("deduplicates case-insensitive email and formatted phone numbers", async () => {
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
});

test("uses normalized name, area and property type when contact details are absent", async () => {
  const lead = {
    fullName: "A  Person",
    preferredArea: "Powai East",
    source: "referral",
    propertyType: "resale",
  };
  const first = await request(app)
    .post("/api/leads")
    .set("Authorization", `Bearer ${adminToken}`)
    .send(lead);
  assert.equal(first.status, 201);

  const history = await request(app)
    .get(`/api/leads/${first.body.id}/history`)
    .set("Authorization", `Bearer ${adminToken}`);
  assert.equal(history.status, 200);
  assert.equal(history.body.history.length, 1);
  assert.equal(history.body.history[0].toStage, "new");

  const duplicate = await request(app)
    .post("/api/leads")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ ...lead, fullName: " a person ", preferredArea: " POWAI   EAST " });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.duplicateOf.matchReason, "name_area_property_type");
});

test("records stage changes and prevents invalid terminal transitions", async () => {
  const moved = await request(app)
    .patch("/api/leads/fixture-lead/stage")
    .set("Authorization", `Bearer ${agentToken}`)
    .send({ stage: "contacted", note: "First call completed" });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.fromStage, "new");

  const history = await request(app)
    .get("/api/leads/fixture-lead/history")
    .set("Authorization", `Bearer ${agentToken}`);
  assert.equal(history.status, 200);
  assert.equal(history.body.history.length, 2);
  assert.equal(history.body.history[1].toStage, "contacted");
  assert.equal(history.body.history[1].note, "First call completed");

  const invalidMove = await request(app)
    .patch("/api/leads/fixture-lead/stage")
    .set("Authorization", `Bearer ${agentToken}`)
    .send({ stage: "won" });
  assert.equal(invalidMove.status, 409);
});

test("enforces agent assignment visibility and admin-only user creation", async () => {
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
});

test("creates a user only for admins and stores a password hash", async () => {
  const response = await request(app)
    .post("/api/users")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({
      fullName: "New Agent",
      email: "new@example.test",
      password: "SafePassword123!",
      role: "agent",
    });
  assert.equal(response.status, 201);
  const stored = db.prepare("SELECT password_hash FROM users WHERE email = ?").get("new@example.test") as
    | { password_hash: string }
    | undefined;
  assert.ok(stored);
  assert.notEqual(stored.password_hash, "SafePassword123!");
  assert.equal(bcrypt.compareSync("SafePassword123!", stored.password_hash), true);
});

test("changes account email and password only after verifying the current password", async () => {
  const rejected = await request(app)
    .patch("/api/auth/credentials")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ currentPassword: "not-the-current-password", email: "updated@example.test" });
  assert.equal(rejected.status, 401);

  const changed = await request(app)
    .patch("/api/auth/credentials")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({
      currentPassword: "DemoPass123!",
      email: "updated@example.test",
      newPassword: "BrandNewSecurePass123!",
    });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.email, "updated@example.test");
  const countBeforeReseed = db.prepare("SELECT COUNT(*) AS count FROM users").get() as { count: number };
  seedDatabase(db);
  const userCount = db.prepare("SELECT COUNT(*) AS count FROM users").get() as { count: number };
  assert.equal(userCount.count, countBeforeReseed.count);

  const oldLogin = await request(app)
    .post("/api/auth/login")
    .send({ email: "admin@realestatehigh.test", password: "DemoPass123!" });
  assert.equal(oldLogin.status, 401);
  const newLogin = await request(app)
    .post("/api/auth/login")
    .send({ email: "updated@example.test", password: "BrandNewSecurePass123!" });
  assert.equal(newLogin.status, 200);
});
