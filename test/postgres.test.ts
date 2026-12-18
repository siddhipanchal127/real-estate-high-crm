import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
let managerToken: string;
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

const customerPassword = "CustomerPass123!";

type TestCustomer = {
  id: string;
  email: string;
  token: string;
};

async function registerCustomer(
  email = `customer-${randomUUID()}@example.test`,
  fullName = "Test Customer",
): Promise<TestCustomer> {
  const response = await request(app)
    .post("/api/customer/register")
    .send({ fullName, email, password: customerPassword });
  assert.equal(response.status, 201);
  assert.equal(typeof response.body.token, "string");
  assert.match(response.body.customer.id, /^[0-9a-f-]{36}$/i);
  return {
    id: response.body.customer.id as string,
    email: response.body.customer.email as string,
    token: response.body.token as string,
  };
}

async function loginCustomer(email: string, password = customerPassword): Promise<string> {
  const response = await request(app)
    .post("/api/customer/login")
    .send({ email, password });
  assert.equal(response.status, 200);
  return response.body.token as string;
}

function customerGet(path: string, token: string) {
  return request(app).get(path).set("Authorization", `Bearer ${token}`);
}

function customerPost(path: string, token: string) {
  return request(app).post(path).set("Authorization", `Bearer ${token}`);
}

function customerPatch(path: string, token: string) {
  return request(app).patch(path).set("Authorization", `Bearer ${token}`);
}

async function insertBooking(customerId: string): Promise<string> {
  const bookingId = randomUUID();
  await pool.query(
    `INSERT INTO bookings (
      id, customer_id, property_name, property_address, booking_date,
      amount_minor, currency, status
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      bookingId,
      customerId,
      "Test Property",
      "10 Sample Road, Bengaluru",
      "2025-03-18",
      1250000,
      "INR",
      "confirmed",
    ],
  );
  return bookingId;
}

async function insertInvoice(customerId: string, bookingId: string): Promise<string> {
  const invoiceId = randomUUID();
  await pool.query(
    `INSERT INTO invoices (
      id, customer_id, booking_id, invoice_number, issue_date, due_date,
      amount_minor, currency, payment_status
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      invoiceId,
      customerId,
      bookingId,
      `INV-${randomUUID()}`,
      "2025-03-18",
      "2025-03-25",
      1250000,
      "INR",
      "pending",
    ],
  );
  return invoiceId;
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
  await pool.query("DELETE FROM support_request_events");
  await pool.query("DELETE FROM support_messages");
  await pool.query("DELETE FROM support_requests");
  await pool.query("DELETE FROM invoice_documents");
  await pool.query("DELETE FROM invoices");
  await pool.query("DELETE FROM bookings");
  await pool.query("DELETE FROM customers");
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
  managerToken = await login("manager@realestatehigh.test");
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

test("registers customers with normalized unique emails and allows login", async () => {
  const registration = await request(app)
    .post("/api/customer/register")
    .send({
      fullName: "Nora Customer",
      email: "  Nora.Customer@Example.Test ",
      password: customerPassword,
    });
  assert.equal(registration.status, 201);
  assert.equal(registration.body.customer.email, "nora.customer@example.test");
  assert.match(registration.body.customer.id, /^[0-9a-f-]{36}$/i);
  assert.equal(typeof registration.body.token, "string");

  const stored = await pool.query<{
    email: string;
    normalized_email: string;
    password_hash: string;
  }>(
    "SELECT email, normalized_email, password_hash FROM customers WHERE id = $1",
    [registration.body.customer.id],
  );
  assert.equal(stored.rows[0]!.email, "nora.customer@example.test");
  assert.equal(stored.rows[0]!.normalized_email, "nora.customer@example.test");
  assert.match(stored.rows[0]!.password_hash, /^\$2[aby]\$12\$/);
  assert.notEqual(stored.rows[0]!.password_hash, customerPassword);

  const loginResponse = await request(app)
    .post("/api/customer/login")
    .send({ email: "NORA.CUSTOMER@EXAMPLE.TEST", password: customerPassword });
  assert.equal(loginResponse.status, 200);
  assert.equal(loginResponse.body.customer.id, registration.body.customer.id);
  assert.equal(typeof loginResponse.body.token, "string");

  const duplicate = await request(app)
    .post("/api/customer/register")
    .send({
      fullName: "Duplicate Customer",
      email: "NORA.CUSTOMER@example.test",
      password: customerPassword,
    });
  assert.equal(duplicate.status, 409);

  const count = await pool.query<{ count: string }>(
    "SELECT COUNT(*) AS count FROM customers WHERE normalized_email = $1",
    ["nora.customer@example.test"],
  );
  assert.equal(count.rows[0]!.count, "1");
});

test("protects customer routes and keeps staff and customer tokens separate", async () => {
  const protectedRequests = [
    request(app).get("/api/customer/me"),
    request(app).get("/api/customer/bookings"),
    request(app).get("/api/customer/invoices"),
    request(app).get(`/api/customer/invoices/${randomUUID()}/download`),
    request(app).get("/api/customer/support"),
  ];
  const unauthenticated = await Promise.all(protectedRequests);
  assert.deepEqual(unauthenticated.map((response) => response.status), [401, 401, 401, 401, 401]);

  const customer = await registerCustomer();
  const customerTokenOnStaffRoute = await customerGet("/api/leads", customer.token);
  assert.equal(customerTokenOnStaffRoute.status, 401);
  const customerTokenOnStaffInbox = await customerGet("/api/staff/support", customer.token);
  assert.equal(customerTokenOnStaffInbox.status, 401);

  const staffTokenOnCustomerRoute = await customerGet("/api/customer/me", adminToken);
  assert.equal(staffTokenOnCustomerRoute.status, 401);
});

test("retrieves and updates only the authenticated customer's profile", async () => {
  const customer = await registerCustomer();
  const profile = await customerGet("/api/customer/me", customer.token);
  assert.equal(profile.status, 200);
  assert.equal(profile.body.customer.id, customer.id);
  assert.equal(profile.body.customer.fullName, "Test Customer");

  const spoofedUpdate = await customerPatch("/api/customer/me", customer.token)
    .send({ fullName: "Spoofed Name", customerId: randomUUID() });
  assert.equal(spoofedUpdate.status, 400);

  const updated = await customerPatch("/api/customer/me", customer.token)
    .send({ fullName: "Updated Customer", phone: "+1 415 555 0100" });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.customer.id, customer.id);
  assert.equal(updated.body.customer.fullName, "Updated Customer");
  assert.equal(updated.body.customer.phone, "+1 415 555 0100");
  assert.equal(updated.body.customer.email, customer.email);
});

test("isolates customer bookings, invoices, and support requests", async () => {
  const customerA = await registerCustomer("customer-a@example.test", "Customer A");
  const customerB = await registerCustomer("customer-b@example.test", "Customer B");
  const bookingId = await insertBooking(customerB.id);
  const invoiceId = await insertInvoice(customerB.id, bookingId);
  const support = await customerPost("/api/customer/support", customerB.token)
    .send({
      subject: "Customer B support request",
      category: "booking",
      message: "Please review my booking.",
    });
  assert.equal(support.status, 201);
  const supportRequestId = support.body.request.id as string;
  assert.match(supportRequestId, /^[0-9a-f-]{36}$/i);

  const bookingsA = await customerGet("/api/customer/bookings", customerA.token);
  const invoicesA = await customerGet("/api/customer/invoices", customerA.token);
  const supportA = await customerGet("/api/customer/support", customerA.token);
  assert.deepEqual(bookingsA.body.bookings, []);
  assert.deepEqual(invoicesA.body.invoices, []);
  assert.deepEqual(supportA.body.requests, []);

  const bookingsB = await customerGet("/api/customer/bookings", customerB.token);
  const invoicesB = await customerGet("/api/customer/invoices", customerB.token);
  assert.equal(bookingsB.body.bookings.length, 1);
  assert.equal(bookingsB.body.bookings[0].id, bookingId);
  assert.equal(invoicesB.body.invoices.length, 1);
  assert.equal(invoicesB.body.invoices[0].id, invoiceId);

  const spoofedQuery = await customerGet(
    `/api/customer/bookings?customerId=${customerB.id}`,
    customerA.token,
  );
  assert.deepEqual(spoofedQuery.body.bookings, []);

  const hiddenRequest = await customerGet(
    `/api/customer/support/${supportRequestId}`,
    customerA.token,
  );
  assert.equal(hiddenRequest.status, 404);
  const hiddenMessagePost = await customerPost(
    `/api/customer/support/${supportRequestId}/messages`,
    customerA.token,
  ).send({ message: "This must not reach Customer B." });
  assert.equal(hiddenMessagePost.status, 404);
});

test("creates support requests and messages while customers cannot set status", async () => {
  const customer = await registerCustomer();
  const created = await customerPost("/api/customer/support", customer.token)
    .send({
      subject: "Booking question",
      category: "booking",
      message: "Please confirm my appointment.",
    });
  assert.equal(created.status, 201);
  assert.equal(created.body.request.status, "open");
  assert.equal(created.body.message.authorType, "customer");
  const requestId = created.body.request.id as string;

  const initialEvent = await pool.query<{
    actor_type: string;
    customer_actor_id: string;
    from_status: string | null;
    to_status: string;
  }>(
    `SELECT actor_type, customer_actor_id, from_status, to_status
     FROM support_request_events WHERE support_request_id = $1`,
    [requestId],
  );
  assert.equal(initialEvent.rows.length, 1);
  assert.equal(initialEvent.rows[0]!.actor_type, "customer");
  assert.equal(initialEvent.rows[0]!.customer_actor_id, customer.id);
  assert.equal(initialEvent.rows[0]!.from_status, null);
  assert.equal(initialEvent.rows[0]!.to_status, "open");

  const message = await customerPost(
    `/api/customer/support/${requestId}/messages`,
    customer.token,
  ).send({ message: "I am following up with more information." });
  assert.equal(message.status, 201);
  assert.equal(message.body.message.authorType, "customer");

  const attemptedStatusUpdate = await customerPost(
    `/api/customer/support/${requestId}/messages`,
    customer.token,
  ).send({ message: "Attempt to change status.", status: "resolved" });
  assert.equal(attemptedStatusUpdate.status, 400);
  const unsupportedStatusRoute = await customerPatch(
    `/api/customer/support/${requestId}`,
    customer.token,
  ).send({ status: "resolved" });
  assert.equal(unsupportedStatusRoute.status, 404);

  const detail = await customerGet(`/api/customer/support/${requestId}`, customer.token);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.request.status, "open");
  assert.equal(detail.body.messages.length, 2);
  const eventCount = await pool.query<{ count: string }>(
    "SELECT COUNT(*) AS count FROM support_request_events WHERE support_request_id = $1",
    [requestId],
  );
  assert.equal(eventCount.rows[0]!.count, "1");
});

test("restricts staff support inbox to admin and manager and audits updates", async () => {
  const customer = await registerCustomer();
  const created = await customerPost("/api/customer/support", customer.token)
    .send({
      subject: "Invoice question",
      category: "payment",
      message: "I have a question about this invoice.",
    });
  assert.equal(created.status, 201);
  const requestId = created.body.request.id as string;

  const agentList = await customerGet("/api/staff/support", agentToken);
  const agentDetail = await customerGet(`/api/staff/support/${requestId}`, agentToken);
  const agentUpdate = await request(app)
    .patch(`/api/staff/support/${requestId}`)
    .set("Authorization", `Bearer ${agentToken}`)
    .send({ status: "resolved" });
  assert.equal(agentList.status, 403);
  assert.equal(agentDetail.status, 403);
  assert.equal(agentUpdate.status, 403);

  const adminUser = await pool.query<{ id: string }>(
    "SELECT id FROM users WHERE role = 'admin' LIMIT 1",
  );
  const adminList = await customerGet("/api/staff/support?status=open", adminToken);
  const managerList = await customerGet("/api/staff/support", managerToken);
  assert.equal(adminList.status, 200);
  assert.equal(managerList.status, 200);
  assert.equal(adminList.body.requests[0].id, requestId);
  assert.equal(managerList.body.requests[0].id, requestId);

  const adminDetail = await customerGet(`/api/staff/support/${requestId}`, adminToken);
  assert.equal(adminDetail.status, 200);
  assert.equal(adminDetail.body.request.customerEmail, customer.email);

  const adminUpdate = await request(app)
    .patch(`/api/staff/support/${requestId}`)
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ status: "in_progress", staffResponse: "An admin is reviewing this." });
  assert.equal(adminUpdate.status, 200);
  assert.equal(adminUpdate.body.request.status, "in_progress");
  assert.equal(adminUpdate.body.response.authorType, "staff");
  assert.equal(adminUpdate.body.response.staffRoleAtTime, "admin");

  const managerDetail = await customerGet(`/api/staff/support/${requestId}`, managerToken);
  assert.equal(managerDetail.status, 200);
  assert.equal(managerDetail.body.messages.length, 2);
  const managerUpdate = await request(app)
    .patch(`/api/staff/support/${requestId}`)
    .set("Authorization", `Bearer ${managerToken}`)
    .send({ status: "resolved", staffResponse: "A manager resolved this request." });
  assert.equal(managerUpdate.status, 200);
  assert.equal(managerUpdate.body.request.status, "resolved");
  assert.equal(managerUpdate.body.response.staffRoleAtTime, "manager");

  const events = await pool.query<{
    actor_type: string;
    customer_actor_id: string | null;
    staff_actor_id: string | null;
    staff_role_at_time: string | null;
    from_status: string | null;
    to_status: string;
  }>(
    `SELECT actor_type, customer_actor_id, staff_actor_id, staff_role_at_time,
       from_status, to_status
     FROM support_request_events
     WHERE support_request_id = $1`,
    [requestId],
  );
  assert.equal(events.rows.length, 3);
  const eventsByStatus = new Map(events.rows.map((event) => [event.to_status, event]));
  assert.equal(eventsByStatus.get("open")!.actor_type, "customer");
  assert.equal(eventsByStatus.get("open")!.customer_actor_id, customer.id);
  assert.equal(eventsByStatus.get("in_progress")!.actor_type, "staff");
  assert.equal(eventsByStatus.get("in_progress")!.staff_actor_id, adminUser.rows[0]!.id);
  assert.equal(eventsByStatus.get("in_progress")!.staff_role_at_time, "admin");
  assert.equal(eventsByStatus.get("in_progress")!.from_status, "open");
  assert.equal(eventsByStatus.get("resolved")!.actor_type, "staff");
  assert.equal(eventsByStatus.get("resolved")!.staff_actor_id, managerId);
  assert.equal(eventsByStatus.get("resolved")!.staff_role_at_time, "manager");
  assert.equal(eventsByStatus.get("resolved")!.from_status, "in_progress");

  const staffMessages = await pool.query<{
    staff_author_id: string | null;
    staff_role_at_time: string | null;
    message: string;
  }>(
    `SELECT staff_author_id, staff_role_at_time, message
     FROM support_messages
     WHERE support_request_id = $1 AND author_type = 'staff'`,
    [requestId],
  );
  assert.equal(staffMessages.rows.length, 2);
  assert.ok(staffMessages.rows.some((row) =>
    row.staff_author_id === adminUser.rows[0]!.id
    && row.staff_role_at_time === "admin"
    && row.message === "An admin is reviewing this.",
  ));
  assert.ok(staffMessages.rows.some((row) =>
    row.staff_author_id === managerId
    && row.staff_role_at_time === "manager"
    && row.message === "A manager resolved this request.",
  ));
});

test("returns 404 when an invoice has no stored PDF", async () => {
  const customer = await registerCustomer();
  const bookingId = await insertBooking(customer.id);
  const invoiceId = await insertInvoice(customer.id, bookingId);

  const invoices = await customerGet("/api/customer/invoices", customer.token);
  assert.equal(invoices.status, 200);
  assert.equal(invoices.body.invoices.length, 1);
  assert.equal(invoices.body.invoices[0].id, invoiceId);
  assert.equal(invoices.body.invoices[0].hasDocument, false);

  const download = await customerGet(
    `/api/customer/invoices/${invoiceId}/download`,
    customer.token,
  );
  assert.equal(download.status, 404);
  assert.deepEqual(download.body, { error: "Invoice document not found" });
});
