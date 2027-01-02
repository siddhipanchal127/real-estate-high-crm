import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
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
import { bootstrapAdmin, seedDatabase, seedDemoProperties } from "../src/postgres/services";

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
const demoPropertyId = "5fc40a2d-c95a-4999-9ba9-34d18743f0a1";

function futureBookingDate(days = 30): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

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

async function insertBooking(
  customerId: string,
  options: {
    bookingDate?: string;
    propertyName?: string;
    propertyAddress?: string;
    amountMinor?: number;
    status?: "pending" | "confirmed" | "in_progress" | "completed" | "cancelled" | "rejected";
  } = {},
): Promise<string> {
  const bookingId = randomUUID();
  await pool.query(
    `INSERT INTO bookings (
      id, customer_id, property_name, property_address, booking_date,
      amount_minor, currency, status
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      bookingId,
      customerId,
      options.propertyName ?? "Test Property",
      options.propertyAddress ?? "10 Sample Road, Bengaluru",
      options.bookingDate ?? "2025-03-18",
      options.amountMinor ?? 1250000,
      "INR",
      options.status ?? "confirmed",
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

function makeMinimalPdf(label = "test"): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> >>",
  ];
  let content = `%PDF-1.4\n% ${label}\n`;
  const offsets: number[] = [];

  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(content, "ascii"));
    content += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(content, "ascii");
  content += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    content += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  content += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`;
  content += `startxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(content, "ascii");
}

function uploadInvoicePdf(
  invoiceId: string,
  token: string,
  pdf: Buffer,
  contentType = "application/pdf",
) {
  return request(app)
    .post(`/api/staff/invoices/${invoiceId}/document`)
    .set("Authorization", `Bearer ${token}`)
    .set("Content-Type", contentType)
    .send(pdf);
}

async function createCustomerInvoice(): Promise<{
  customer: TestCustomer;
  invoiceId: string;
}> {
  const customer = await registerCustomer();
  const bookingId = await insertBooking(customer.id);
  const invoiceId = await insertInvoice(customer.id, bookingId);
  return { customer, invoiceId };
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
  await seedDatabase(pool, "test");
  await seedDemoProperties(pool, "test");
  app = createApp(pool, jwtSecret);
});

after(async () => {
  if (pool) await pool.end();
  if (socketServer) await socketServer.stop();
  if (database) await database.close();
});

beforeEach(async () => {
  await pool.query("DELETE FROM booking_status_events");
  await pool.query("DELETE FROM support_request_events");
  await pool.query("DELETE FROM support_messages");
  await pool.query("DELETE FROM support_requests");
  await pool.query("DELETE FROM invoice_documents");
  await pool.query("DELETE FROM invoices");
  await pool.query("DELETE FROM bookings");
  await pool.query("UPDATE properties SET is_published = TRUE, is_available = TRUE");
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
  await seedDatabase(pool, "test");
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

test("serves public property listings and details without exposing private fields", async () => {
  const bookingDate = futureBookingDate();
  const listing = await request(app)
    .get("/api/customer/properties")
    .query({ bookingDate });
  assert.equal(listing.status, 200);
  assert.equal(listing.body.bookingDate, bookingDate);
  assert.ok(listing.body.properties.length >= 3);

  const property = listing.body.properties.find(
    (item: { id: string }) => item.id === demoPropertyId,
  );
  assert.ok(property);
  assert.deepEqual(Object.keys(property).sort(), [
    "address",
    "currency",
    "description",
    "id",
    "imageUrl",
    "isAvailable",
    "isDemo",
    "name",
    "priceMinor",
    "slug",
  ]);
  assert.equal(property.isDemo, true);
  assert.equal(property.isAvailable, true);
  assert.match(property.imageUrl, /^\/properties\/[A-Za-z0-9_-]+\.webp$/);

  const detail = await request(app)
    .get(`/api/customer/properties/${demoPropertyId}`)
    .query({ bookingDate });
  assert.equal(detail.status, 200);
  assert.equal(detail.body.property.id, demoPropertyId);
  assert.equal(detail.body.property.priceMinor, property.priceMinor);

  const missing = await request(app).get(`/api/customer/properties/${randomUUID()}`);
  assert.equal(missing.status, 404);
  const invalidDate = await request(app)
    .get("/api/customer/properties")
    .query({ bookingDate: "2025-02-30" });
  assert.equal(invalidDate.status, 400);
});

test("creates pending bookings from server property data and enforces customer ownership", async () => {
  const customer = await registerCustomer("property-booking@example.test", "Property Booker");
  const otherCustomer = await registerCustomer("other-property-booking@example.test");
  const bookingDate = futureBookingDate();
  const requestBody = { propertyId: demoPropertyId, bookingDate };

  const unauthenticated = await request(app)
    .post("/api/customer/bookings")
    .send(requestBody);
  const staffAccess = await request(app)
    .post("/api/customer/bookings")
    .set("Authorization", `Bearer ${adminToken}`)
    .send(requestBody);
  assert.equal(unauthenticated.status, 401);
  assert.equal(staffAccess.status, 401);

  const spoofedFields = await customerPost("/api/customer/bookings", customer.token)
    .send({
      ...requestBody,
      customerId: otherCustomer.id,
      propertyName: "Client-supplied property",
      propertyAddress: "Client-supplied address",
      amountMinor: 1,
      currency: "USD",
      status: "confirmed",
    });
  assert.equal(spoofedFields.status, 400);

  const created = await customerPost("/api/customer/bookings", customer.token).send(requestBody);
  assert.equal(created.status, 201);
  assert.equal(created.body.booking.bookingDate, bookingDate);
  assert.equal(created.body.booking.status, "pending");
  assert.equal(created.body.booking.propertyId, demoPropertyId);
  assert.equal("customerId" in created.body.booking, false);

  const stored = await pool.query<{
    customer_id: string;
    property_id: string;
    property_name: string;
    property_address: string;
    amount_minor: string;
    currency: string;
    status: string;
  }>(
    `SELECT customer_id, property_id, property_name, property_address,
      amount_minor::text, currency, status
     FROM bookings WHERE id = $1`,
    [created.body.booking.id],
  );
  const property = await pool.query<{
    name: string;
    address: string;
    price_minor: string;
    currency: string;
  }>(
    "SELECT name, address, price_minor::text, currency FROM properties WHERE id = $1",
    [demoPropertyId],
  );
  assert.equal(stored.rows[0]!.customer_id, customer.id);
  assert.equal(stored.rows[0]!.property_id, demoPropertyId);
  assert.equal(stored.rows[0]!.property_name, property.rows[0]!.name);
  assert.equal(stored.rows[0]!.property_address, property.rows[0]!.address);
  assert.equal(stored.rows[0]!.amount_minor, property.rows[0]!.price_minor);
  assert.equal(stored.rows[0]!.currency, property.rows[0]!.currency);
  assert.equal(stored.rows[0]!.status, "pending");

  const otherBookings = await customerGet("/api/customer/bookings", otherCustomer.token);
  assert.deepEqual(otherBookings.body.bookings, []);
  const adminBookings = await request(app)
    .get("/api/admin/bookings")
    .set("Authorization", `Bearer ${managerToken}`);
  assert.equal(adminBookings.status, 200);
  assert.equal(adminBookings.body.bookings.length, 1);
  assert.equal(adminBookings.body.bookings[0].customerName, "Property Booker");
  assert.equal(adminBookings.body.bookings[0].status, "pending");
});

test("prevents duplicate property-date bookings and reuses released dates after rejection", async () => {
  const customer = await registerCustomer();
  const bookingDate = futureBookingDate(31);
  const first = await customerPost("/api/customer/bookings", customer.token)
    .send({ propertyId: demoPropertyId, bookingDate });
  assert.equal(first.status, 201);

  const unavailableListing = await request(app)
    .get("/api/customer/properties")
    .query({ bookingDate });
  assert.equal(
    unavailableListing.body.properties.find(
      (item: { id: string }) => item.id === demoPropertyId,
    ).isAvailable,
    false,
  );

  const duplicate = await customerPost("/api/customer/bookings", customer.token)
    .send({ propertyId: demoPropertyId, bookingDate });
  assert.equal(duplicate.status, 409);

  const rejected = await request(app)
    .patch(`/api/admin/bookings/${first.body.booking.id}/decision`)
    .set("Authorization", `Bearer ${managerToken}`)
    .send({ decision: "reject" });
  assert.equal(rejected.status, 200);

  const second = await customerPost("/api/customer/bookings", customer.token)
    .send({ propertyId: demoPropertyId, bookingDate });
  assert.equal(second.status, 201);
  const approved = await request(app)
    .patch(`/api/admin/bookings/${second.body.booking.id}/decision`)
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ decision: "approve" });
  assert.equal(approved.status, 200);

  const afterApproval = await customerPost("/api/customer/bookings", customer.token)
    .send({ propertyId: demoPropertyId, bookingDate });
  assert.equal(afterApproval.status, 409);
});

test("serializes concurrent bookings and prevents demo property seeding in production", async () => {
  const customer = await registerCustomer();
  const bookingDate = futureBookingDate(32);
  const [first, second] = await Promise.all([
    customerPost("/api/customer/bookings", customer.token)
      .send({ propertyId: demoPropertyId, bookingDate }),
    customerPost("/api/customer/bookings", customer.token)
      .send({ propertyId: demoPropertyId, bookingDate }),
  ]);
  assert.deepEqual([first.status, second.status].sort(), [201, 409]);

  const originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    await assert.rejects(
      seedDemoProperties(pool, "development"),
      /Demo properties cannot be seeded in production/,
    );
    await assert.rejects(
      seedDatabase(pool, "development"),
      /Demo accounts cannot be seeded in production/,
    );
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  }
});

test("adds the property catalog without altering historical bookings or invoice ownership", async () => {
  const migrationDatabase = new PGlite();
  await migrationDatabase.waitReady;
  const migrationSocketServer = new PGLiteSocketServer({
    db: migrationDatabase,
    port: 0,
    host: "127.0.0.1",
    maxConnections: 2,
  });
  const temporaryMigrationsDir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-property-migrations-"));
  let migrationPool: Pool | undefined;

  try {
    await migrationSocketServer.start();
    const [host, port] = migrationSocketServer.getServerConn().split(":");
    migrationPool = new Pool({
      connectionString: `postgresql://postgres@${host}:${port}/postgres?sslmode=disable`,
      max: 2,
    });

    const sourceMigrationsDir = path.resolve(process.cwd(), "migrations", "postgres");
    const priorMigrations = fs.readdirSync(sourceMigrationsDir)
      .filter((name) => name.endsWith(".sql") && name < "005_property_catalog.sql");
    assert.ok(priorMigrations.length > 0);
    for (const name of priorMigrations) {
      fs.copyFileSync(
        path.join(sourceMigrationsDir, name),
        path.join(temporaryMigrationsDir, name),
      );
    }
    await migrateDatabase(migrationPool, temporaryMigrationsDir);

    const customerId = randomUUID();
    const bookingId = randomUUID();
    const invoiceId = randomUUID();
    await migrationPool.query(
      `INSERT INTO customers (id, full_name, email, normalized_email, password_hash)
       VALUES ($1, 'Historical Customer', 'historical@example.test',
         'historical@example.test', $2)`,
      [customerId, `$2b$12$${"a".repeat(53)}`],
    );
    await migrationPool.query(
      `INSERT INTO bookings (
        id, customer_id, property_name, property_address, booking_date, amount_minor
      ) VALUES ($1, $2, 'Legacy Residence', 'Legacy Address', '2024-06-15', 9900000)`,
      [bookingId, customerId],
    );
    await migrationPool.query(
      `INSERT INTO invoices (
        id, customer_id, booking_id, invoice_number, issue_date, amount_minor
      ) VALUES ($1, $2, $3, 'LEGACY-INVOICE', '2024-06-15', 9900000)`,
      [invoiceId, customerId, bookingId],
    );

    const propertyMigration = fs.readdirSync(sourceMigrationsDir)
      .find((name) => name === "005_property_catalog.sql");
    assert.ok(propertyMigration);
    fs.copyFileSync(
      path.join(sourceMigrationsDir, propertyMigration),
      path.join(temporaryMigrationsDir, propertyMigration),
    );
    await migrateDatabase(migrationPool, temporaryMigrationsDir);

    const preserved = await migrationPool.query<{
      property_id: string | null;
      property_name: string;
      property_address: string;
      amount_minor: string;
      invoice_id: string;
      invoice_booking_id: string;
    }>(
      `SELECT b.property_id, b.property_name, b.property_address,
        b.amount_minor::text, i.id AS invoice_id, i.booking_id AS invoice_booking_id
       FROM bookings b
       JOIN invoices i ON i.booking_id = b.id AND i.customer_id = b.customer_id
       WHERE b.id = $1 AND i.id = $2`,
      [bookingId, invoiceId],
    );
    assert.equal(preserved.rows.length, 1);
    assert.equal(preserved.rows[0]!.property_id, null);
    assert.equal(preserved.rows[0]!.property_name, "Legacy Residence");
    assert.equal(preserved.rows[0]!.property_address, "Legacy Address");
    assert.equal(preserved.rows[0]!.amount_minor, "9900000");
    assert.equal(preserved.rows[0]!.invoice_id, invoiceId);
    assert.equal(preserved.rows[0]!.invoice_booking_id, bookingId);
  } finally {
    if (migrationPool) await migrationPool.end();
    await migrationSocketServer.stop();
    await migrationDatabase.close();
    fs.rmSync(temporaryMigrationsDir, { recursive: true, force: true });
  }
});

test("lists admin bookings with safe customer fields and role authorization", async () => {
  const customer = await registerCustomer("booking-list@example.test", "Booking List Customer");
  await insertBooking(customer.id, {
    status: "pending",
    propertyName: "Aster House",
    propertyAddress: "10 Garden Road, Bengaluru",
  });

  const unauthenticated = await request(app).get("/api/admin/bookings");
  const customerAccess = await customerGet("/api/admin/bookings", customer.token);
  const agentAccess = await request(app)
    .get("/api/admin/bookings")
    .set("Authorization", `Bearer ${agentToken}`);
  assert.equal(unauthenticated.status, 401);
  assert.equal(customerAccess.status, 401);
  assert.equal(agentAccess.status, 403);

  const response = await request(app)
    .get("/api/admin/bookings")
    .set("Authorization", `Bearer ${adminToken}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers["cache-control"], "private, no-store");
  assert.equal(response.body.bookings.length, 1);
  assert.deepEqual(Object.keys(response.body.bookings[0]).sort(), [
    "amountMinor",
    "bookingDate",
    "createdAt",
    "currency",
    "customerEmail",
    "customerId",
    "customerName",
    "customerPhone",
    "id",
    "propertyAddress",
    "propertyName",
    "status",
    "updatedAt",
  ]);
  assert.equal(response.body.bookings[0].customerName, "Booking List Customer");
  assert.equal(response.body.bookings[0].customerEmail, customer.email);
  assert.equal("password_hash" in response.body.bookings[0], false);
  assert.equal(response.body.bookings[0].status, "pending");
});

test("filters admin bookings by status and searches customer and property fields", async () => {
  const customer = await registerCustomer("booking-search@example.test", "Searchable Customer");
  await insertBooking(customer.id, {
    status: "pending",
    propertyName: "Willow Residence",
    propertyAddress: "45 Quiet Garden, Pune",
  });
  await insertBooking(customer.id, {
    status: "confirmed",
    propertyName: "Harbor Apartment",
    propertyAddress: "2 Bay Street, Pune",
  });

  const byProperty = await request(app)
    .get("/api/admin/bookings?status=pending&search=garden")
    .set("Authorization", `Bearer ${managerToken}`);
  assert.equal(byProperty.status, 200);
  assert.equal(byProperty.body.bookings.length, 1);
  assert.equal(byProperty.body.bookings[0].propertyName, "Willow Residence");

  const byCustomer = await request(app)
    .get("/api/admin/bookings")
    .query({ search: "booking-search@example.test" })
    .set("Authorization", `Bearer ${adminToken}`);
  assert.equal(byCustomer.status, 200);
  assert.equal(byCustomer.body.bookings.length, 2);

  const invalidStatus = await request(app)
    .get("/api/admin/bookings?status=unknown")
    .set("Authorization", `Bearer ${adminToken}`);
  assert.equal(invalidStatus.status, 400);
});

test("paginates admin bookings with a stable bounded cursor", async () => {
  const customer = await registerCustomer();
  const ids = await Promise.all([
    insertBooking(customer.id, { bookingDate: "2025-04-02" }),
    insertBooking(customer.id, { bookingDate: "2025-04-02" }),
    insertBooking(customer.id, { bookingDate: "2025-04-02" }),
  ]);
  const firstPage = await request(app)
    .get("/api/admin/bookings?limit=2")
    .set("Authorization", `Bearer ${adminToken}`);
  assert.equal(firstPage.status, 200);
  assert.equal(firstPage.body.bookings.length, 2);
  assert.equal(firstPage.body.pagination.hasMore, true);
  assert.ok(firstPage.body.pagination.nextCursor);
  assert.deepEqual(
    firstPage.body.bookings.map((booking: { id: string }) => booking.id),
    [...ids].sort().reverse().slice(0, 2),
  );

  const secondPage = await request(app)
    .get(`/api/admin/bookings?limit=2&cursor=${encodeURIComponent(firstPage.body.pagination.nextCursor)}`)
    .set("Authorization", `Bearer ${adminToken}`);
  assert.equal(secondPage.status, 200);
  assert.equal(secondPage.body.bookings.length, 1);
  assert.equal(secondPage.body.pagination.hasMore, false);
  assert.equal(secondPage.body.bookings[0].id, [...ids].sort().reverse()[2]);

  const invalidCursor = await request(app)
    .get("/api/admin/bookings?cursor=not-a-valid-cursor")
    .set("Authorization", `Bearer ${adminToken}`);
  assert.equal(invalidCursor.status, 400);
});

test("approves a pending booking and records its staff audit event", async () => {
  const customer = await registerCustomer();
  const bookingId = await insertBooking(customer.id, { status: "pending" });

  const response = await request(app)
    .patch(`/api/admin/bookings/${bookingId}/decision`)
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ decision: "approve" });
  assert.equal(response.status, 200);
  assert.equal(response.body.booking.id, bookingId);
  assert.equal(response.body.booking.status, "confirmed");
  assert.equal(response.body.decision, "approve");

  const audit = await pool.query<{
    customer_id: string;
    staff_actor_id: string;
    staff_role_at_time: string;
    action: string;
    from_status: string;
    to_status: string;
    created_at: Date;
  }>(
    `SELECT customer_id, staff_actor_id, staff_role_at_time, action,
      from_status, to_status, created_at
     FROM booking_status_events WHERE booking_id = $1`,
    [bookingId],
  );
  assert.equal(audit.rows.length, 1);
  assert.equal(audit.rows[0]!.customer_id, customer.id);
  assert.equal(audit.rows[0]!.staff_actor_id, (await pool.query(
    "SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1",
  )).rows[0]!.id);
  assert.equal(audit.rows[0]!.staff_role_at_time, "admin");
  assert.equal(audit.rows[0]!.action, "approve");
  assert.equal(audit.rows[0]!.from_status, "pending");
  assert.equal(audit.rows[0]!.to_status, "confirmed");
  assert.ok(audit.rows[0]!.created_at);

  const customerBookings = await customerGet("/api/customer/bookings", customer.token);
  assert.equal(customerBookings.status, 200);
  assert.equal(customerBookings.body.bookings[0].status, "confirmed");
});

test("rejects a pending booking as a manager and preserves the customer status view", async () => {
  const customer = await registerCustomer();
  const bookingId = await insertBooking(customer.id, { status: "pending" });

  const response = await request(app)
    .patch(`/api/admin/bookings/${bookingId}/decision`)
    .set("Authorization", `Bearer ${managerToken}`)
    .send({ decision: "reject" });
  assert.equal(response.status, 200);
  assert.equal(response.body.booking.status, "rejected");
  assert.equal(response.body.decision, "reject");

  const audit = await pool.query<{
    staff_actor_id: string;
    staff_role_at_time: string;
    action: string;
    to_status: string;
  }>(
    `SELECT staff_actor_id, staff_role_at_time, action, to_status
     FROM booking_status_events WHERE booking_id = $1`,
    [bookingId],
  );
  assert.equal(audit.rows.length, 1);
  assert.equal(audit.rows[0]!.staff_actor_id, managerId);
  assert.equal(audit.rows[0]!.staff_role_at_time, "manager");
  assert.equal(audit.rows[0]!.action, "reject");
  assert.equal(audit.rows[0]!.to_status, "rejected");

  const customerBookings = await customerGet("/api/customer/bookings", customer.token);
  assert.equal(customerBookings.status, 200);
  assert.equal(customerBookings.body.bookings[0].status, "rejected");
});

test("serializes booking decisions and rejects missing, decided, and unauthorized requests", async () => {
  const customer = await registerCustomer();
  const bookingId = await insertBooking(customer.id, {
    status: "pending",
    propertyName: "Unchanged Property",
    propertyAddress: "7 Original Avenue, Delhi",
  });
  const url = `/api/admin/bookings/${bookingId}/decision`;
  const [first, second] = await Promise.all([
    request(app).patch(url).set("Authorization", `Bearer ${adminToken}`).send({ decision: "approve" }),
    request(app).patch(url).set("Authorization", `Bearer ${managerToken}`).send({ decision: "reject" }),
  ]);
  assert.deepEqual([first.status, second.status].sort(), [200, 409]);

  const missing = await request(app)
    .patch(`/api/admin/bookings/${randomUUID()}/decision`)
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ decision: "approve" });
  const agent = await request(app)
    .patch(`/api/admin/bookings/${bookingId}/decision`)
    .set("Authorization", `Bearer ${agentToken}`)
    .send({ decision: "approve" });
  const customerAccess = await customerPatch(url, customer.token).send({ decision: "approve" });
  const unauthenticated = await request(app).patch(url).send({ decision: "approve" });
  const decidedAgain = await request(app)
    .patch(url)
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ decision: "reject" });
  assert.equal(missing.status, 404);
  assert.equal(agent.status, 403);
  assert.equal(customerAccess.status, 401);
  assert.equal(unauthenticated.status, 401);
  assert.equal(decidedAgain.status, 409);

  const result = await pool.query<{
    customer_id: string;
    property_name: string;
    property_address: string;
    status: string;
  }>(
    `SELECT customer_id, property_name, property_address, status
     FROM bookings WHERE id = $1`,
    [bookingId],
  );
  assert.equal(result.rows[0]!.customer_id, customer.id);
  assert.equal(result.rows[0]!.property_name, "Unchanged Property");
  assert.equal(result.rows[0]!.property_address, "7 Original Avenue, Delhi");
  assert.ok(["confirmed", "rejected"].includes(result.rows[0]!.status));
  const auditCount = await pool.query<{ count: string }>(
    "SELECT COUNT(*) AS count FROM booking_status_events WHERE booking_id = $1",
    [bookingId],
  );
  assert.equal(auditCount.rows[0]!.count, "1");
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

test("admin customer directory enforces staff roles and returns only safe fields", async () => {
  const customer = await registerCustomer(
    "directory-customer@example.test",
    "Amara Kapoor",
  );
  await pool.query("UPDATE customers SET phone = $2 WHERE id = $1", [customer.id, "+91 77777 88888"]);

  const unauthenticated = await request(app).get("/api/admin/customers");
  const agent = await customerGet("/api/admin/customers", agentToken);
  const admin = await customerGet("/api/admin/customers", adminToken);
  const manager = await customerGet("/api/admin/customers", managerToken);

  assert.equal(unauthenticated.status, 401);
  assert.equal(agent.status, 403);
  assert.equal(admin.status, 200);
  assert.equal(manager.status, 200);

  const result = admin.body.customers.find(
    (entry: { id: string }) => entry.id === customer.id,
  );
  assert.deepEqual(Object.keys(result).sort(), ["createdAt", "email", "fullName", "id", "phone"]);
  assert.equal(result.fullName, "Amara Kapoor");
  assert.equal(result.email, customer.email);
  assert.equal(result.phone, "+91 77777 88888");
  assert.equal(Number.isNaN(Date.parse(result.createdAt)), false);
  assert.equal(JSON.stringify(result).includes("password"), false);
  assert.equal(JSON.stringify(result).includes("normalized_email"), false);
  assert.equal(admin.headers["cache-control"], "private, no-store");
});

test("admin customer directory searches name, email, and phone", async () => {
  const customer = await registerCustomer(
    "violet.search@example.test",
    "Violet Caruso",
  );
  await pool.query("UPDATE customers SET phone = $2 WHERE id = $1", [customer.id, "+91 77777 12345"]);
  await registerCustomer("another-customer@example.test", "Other Customer");

  for (const search of ["violet caruso", "search@example", "77777 12345"]) {
    const response = await customerGet(
      `/api/admin/customers?search=${encodeURIComponent(search)}`,
      managerToken,
    );
    assert.equal(response.status, 200);
    assert.deepEqual(
      response.body.customers.map((entry: { id: string }) => entry.id),
      [customer.id],
    );
  }
});

test("admin customer directory paginates without gaps for matching timestamps", async () => {
  const customers = await Promise.all([
    registerCustomer("cursor-a@example.test", "Cursor A"),
    registerCustomer("cursor-b@example.test", "Cursor B"),
    registerCustomer("cursor-c@example.test", "Cursor C"),
  ]);
  const timestamp = "2024-04-05T06:07:08.123456Z";
  await pool.query("UPDATE customers SET created_at = $1::timestamptz", [timestamp]);

  const firstPage = await customerGet("/api/admin/customers?limit=2", adminToken);
  assert.equal(firstPage.status, 200);
  assert.equal(firstPage.body.customers.length, 2);
  assert.equal(firstPage.body.pagination.hasMore, true);
  assert.equal(typeof firstPage.body.pagination.nextCursor, "string");
  const secondPage = await customerGet(
    `/api/admin/customers?limit=2&cursor=${encodeURIComponent(firstPage.body.pagination.nextCursor)}`,
    adminToken,
  );
  assert.equal(secondPage.status, 200, JSON.stringify(secondPage.body));
  assert.equal(secondPage.body.customers.length, 1);
  assert.equal(secondPage.body.pagination.hasMore, false);
  assert.equal(secondPage.body.pagination.nextCursor, null);

  const actualIds = [...firstPage.body.customers, ...secondPage.body.customers]
    .map((entry: { id: string }) => entry.id);
  const expectedIds = customers.map((customer) => customer.id).sort().reverse();
  assert.deepEqual(actualIds, expectedIds);

  const invalidLimit = await customerGet("/api/admin/customers?limit=101", adminToken);
  const invalidCursor = await customerGet("/api/admin/customers?cursor=not-a-cursor", adminToken);
  assert.equal(invalidLimit.status, 400);
  assert.equal(invalidCursor.status, 400);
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

test("uploads valid invoice PDFs for admins and managers with derived ownership", async () => {
  const first = await createCustomerInvoice();
  const second = await createCustomerInvoice();
  const firstPdf = makeMinimalPdf("admin-upload");
  const secondPdf = makeMinimalPdf("manager-upload");

  const agentUpload = await uploadInvoicePdf(first.invoiceId, agentToken, firstPdf);
  const customerUpload = await uploadInvoicePdf(
    first.invoiceId,
    first.customer.token,
    firstPdf,
  );
  assert.equal(agentUpload.status, 403);
  assert.equal(customerUpload.status, 401);

  const adminUpload = await uploadInvoicePdf(first.invoiceId, adminToken, firstPdf);
  const managerUpload = await uploadInvoicePdf(second.invoiceId, managerToken, secondPdf);
  assert.equal(adminUpload.status, 201);
  assert.deepEqual(adminUpload.body, { invoiceId: first.invoiceId, uploaded: true });
  assert.equal(managerUpload.status, 201);

  const stored = await pool.query<{
    customer_id: string;
    pdf_bytes: Buffer;
    sha256: string;
    uploaded_by_staff_id: string;
  }>(
    `SELECT customer_id, pdf_bytes, sha256, uploaded_by_staff_id
     FROM invoice_documents
     WHERE invoice_id = $1`,
    [first.invoiceId],
  );
  assert.equal(stored.rows.length, 1);
  assert.equal(stored.rows[0]!.customer_id, first.customer.id);
  assert.deepEqual(stored.rows[0]!.pdf_bytes, firstPdf);
  assert.equal(
    stored.rows[0]!.sha256,
    createHash("sha256").update(firstPdf).digest("hex"),
  );

  const managerDocument = await pool.query<{
    customer_id: string;
    uploaded_by_staff_id: string;
  }>(
    `SELECT customer_id, uploaded_by_staff_id
     FROM invoice_documents
     WHERE invoice_id = $1`,
    [second.invoiceId],
  );
  assert.equal(managerDocument.rows[0]!.customer_id, second.customer.id);
  const managerUser = await pool.query<{ id: string }>(
    "SELECT id FROM users WHERE role = 'manager' LIMIT 1",
  );
  assert.equal(managerDocument.rows[0]!.uploaded_by_staff_id, managerUser.rows[0]!.id);
});

test("rejects invalid invoice PDFs, unsupported MIME types, and missing invoices", async () => {
  const { invoiceId } = await createCustomerInvoice();
  const validPdf = makeMinimalPdf();

  const unsupportedMime = await uploadInvoicePdf(
    invoiceId,
    adminToken,
    validPdf,
    "application/octet-stream",
  );
  assert.equal(unsupportedMime.status, 415);

  const invalidSignature = await uploadInvoicePdf(
    invoiceId,
    adminToken,
    Buffer.from("not a PDF %%EOF", "ascii"),
  );
  assert.equal(invalidSignature.status, 400);

  const invalidFooter = await uploadInvoicePdf(
    invoiceId,
    adminToken,
    Buffer.from("%PDF-1.4\nnot a complete PDF", "ascii"),
  );
  assert.equal(invalidFooter.status, 400);

  const missingInvoice = await uploadInvoicePdf(randomUUID(), adminToken, validPdf);
  assert.equal(missingInvoice.status, 404);

  const count = await pool.query<{ count: string }>(
    "SELECT COUNT(*) AS count FROM invoice_documents",
  );
  assert.equal(count.rows[0]!.count, "0");
});

test("rejects invoice PDF uploads larger than 25 MiB", async () => {
  const { invoiceId } = await createCustomerInvoice();
  const oversizedPdf = Buffer.alloc(25 * 1024 * 1024 + 1, 0x41);

  const response = await uploadInvoicePdf(invoiceId, adminToken, oversizedPdf);
  assert.equal(response.status, 413);
});

test("rejects duplicate invoice PDF uploads without replacing the stored document", async () => {
  const { invoiceId, customer } = await createCustomerInvoice();
  const originalPdf = makeMinimalPdf("original");
  const replacementPdf = makeMinimalPdf("replacement");

  const originalUpload = await uploadInvoicePdf(invoiceId, adminToken, originalPdf);
  const duplicateUpload = await uploadInvoicePdf(invoiceId, managerToken, replacementPdf);
  assert.equal(originalUpload.status, 201);
  assert.equal(duplicateUpload.status, 409);

  const stored = await pool.query<{ customer_id: string; pdf_bytes: Buffer }>(
    "SELECT customer_id, pdf_bytes FROM invoice_documents WHERE invoice_id = $1",
    [invoiceId],
  );
  assert.equal(stored.rows.length, 1);
  assert.equal(stored.rows[0]!.customer_id, customer.id);
  assert.deepEqual(stored.rows[0]!.pdf_bytes, originalPdf);
});

test("downloads an uploaded PDF only for its owning customer", async () => {
  const owner = await createCustomerInvoice();
  const otherCustomer = await registerCustomer();
  const pdf = makeMinimalPdf("download");
  const upload = await uploadInvoicePdf(owner.invoiceId, adminToken, pdf);
  assert.equal(upload.status, 201);

  const ownerDownload = await customerGet(
    `/api/customer/invoices/${owner.invoiceId}/download`,
    owner.customer.token,
  )
    .buffer(true)
    .parse((response, callback) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      response.on("end", () => callback(null, Buffer.concat(chunks)));
    });
  assert.equal(ownerDownload.status, 200);
  assert.equal(ownerDownload.headers["content-type"], "application/pdf");
  assert.match(
    ownerDownload.headers["content-disposition"],
    new RegExp(`attachment; filename="invoice-${owner.invoiceId}\\.pdf"`),
  );
  assert.deepEqual(ownerDownload.body, pdf);

  const otherCustomerDownload = await customerGet(
    `/api/customer/invoices/${owner.invoiceId}/download`,
    otherCustomer.token,
  );
  assert.equal(otherCustomerDownload.status, 404);
  assert.deepEqual(otherCustomerDownload.body, { error: "Invoice document not found" });
});
