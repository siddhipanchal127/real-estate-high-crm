import assert from "node:assert/strict";
import type Database from "better-sqlite3";
import { after, before, test } from "node:test";
import path from "node:path";
import bcrypt from "bcryptjs";
import { openDatabase, migrateDatabase } from "../src/db";
import { bootstrapAdmin } from "../src/services/bootstrap-admin";

let db: Database.Database;

before(() => {
  db = openDatabase(":memory:");
  migrateDatabase(db, path.resolve(process.cwd(), "migrations"));
});

after(() => db.close());

test("bootstraps one hashed admin and never resets an existing account", () => {
  const input = {
    name: "First Admin",
    email: "FIRST@EXAMPLE.TEST",
    password: "A-unique-admin-passphrase-2026",
  };
  assert.equal(bootstrapAdmin(db, input), true);

  const admin = db.prepare(
    "SELECT email, full_name, role, password_hash FROM users",
  ).get() as { email: string; full_name: string; role: string; password_hash: string };
  assert.equal(admin.email, "first@example.test");
  assert.equal(admin.full_name, "First Admin");
  assert.equal(admin.role, "admin");
  assert.equal(bcrypt.compareSync(input.password, admin.password_hash), true);

  assert.equal(bootstrapAdmin(db, {
    name: "Replacement",
    email: "replacement@example.test",
    password: "Another-unique-passphrase-2026",
  }), false);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM users").get()?.count, 1);
});

test("requires valid bootstrap credentials only when the database is empty", () => {
  const emptyDb = openDatabase(":memory:");
  migrateDatabase(emptyDb, path.resolve(process.cwd(), "migrations"));
  try {
    assert.throws(
      () => bootstrapAdmin(emptyDb, { name: undefined, email: undefined, password: undefined }),
      /Cannot start without a valid first admin/,
    );
    assert.equal(emptyDb.prepare("SELECT COUNT(*) AS count FROM users").get()?.count, 0);
  } finally {
    emptyDb.close();
  }
});
