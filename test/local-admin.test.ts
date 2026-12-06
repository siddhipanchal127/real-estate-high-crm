import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { test } from "node:test";
import type Database from "better-sqlite3";
import { openDatabase, migrateDatabase } from "../src/db";
import { configureLocalAdmin, type LocalAdminInput } from "../src/services/configure-local-admin";

function createDatabase(): Database.Database {
  const db = openDatabase(":memory:");
  migrateDatabase(db);
  return db;
}

function snapshotCrmRecords(db: Database.Database) {
  return {
    users: db.prepare("SELECT * FROM users ORDER BY id").all(),
    leads: db.prepare("SELECT * FROM leads ORDER BY id").all(),
    history: db.prepare("SELECT * FROM lead_stage_history ORDER BY id").all(),
  };
}

test("updates the existing admin credentials without changing CRM records or IDs", () => {
  const db = createDatabase();
  try {
    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, role)
      VALUES ('existing-admin', 'old-admin@example.test', 'existing-hash', 'Old Admin', 'admin')
    `).run();
    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, role)
      VALUES ('existing-agent', 'agent@example.test', 'agent-hash', 'Existing Agent', 'agent')
    `).run();
    db.prepare(`
      INSERT INTO leads (
        id, full_name, normalized_name, source, property_type, assigned_to, created_by
      ) VALUES ('existing-lead', 'Existing Lead', 'existing lead', 'website', 'rental',
        'existing-agent', 'existing-admin')
    `).run();
    db.prepare(`
      INSERT INTO lead_stage_history (id, lead_id, from_stage, to_stage, changed_by, note)
      VALUES ('existing-history', 'existing-lead', NULL, 'new', 'existing-admin', 'Lead created')
    `).run();

    assert.equal(configureLocalAdmin(db, {
      name: "My Admin",
      email: "MY.ADMIN@example.test",
      password: "A-new-local-password-2026",
    }), false);

    const admin = db.prepare(
      "SELECT id, email, full_name, role, password_hash FROM users WHERE role = 'admin'",
    ).get() as {
      id: string;
      email: string;
      full_name: string;
      role: string;
      password_hash: string;
    };
    assert.equal(admin.id, "existing-admin");
    assert.equal(admin.email, "my.admin@example.test");
    assert.equal(admin.full_name, "My Admin");
    assert.equal(admin.role, "admin");
    assert.equal(bcrypt.compareSync("A-new-local-password-2026", admin.password_hash), true);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM users").get()?.count, 2);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM leads").get()?.count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM lead_stage_history").get()?.count, 1);
    assert.equal(
      (db.prepare("SELECT created_by FROM leads WHERE id = 'existing-lead'").get() as { created_by: string }).created_by,
      "existing-admin",
    );
  } finally {
    db.close();
  }
});

test("adds an admin when users exist but no admin exists", () => {
  const db = createDatabase();
  try {
    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, role)
      VALUES ('existing-agent', 'agent@example.test', 'agent-hash', 'Existing Agent', 'agent')
    `).run();

    assert.equal(configureLocalAdmin(db, {
      name: "New Admin",
      email: "new-admin@example.test",
      password: "A-new-local-password-2026",
    }), true);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM users").get()?.count, 2);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get()?.count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM users WHERE id = 'existing-agent'").get()?.count, 1);
  } finally {
    db.close();
  }
});

test("refuses an email already assigned to another user without changing records", () => {
  const db = createDatabase();
  try {
    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, role)
      VALUES ('existing-admin', 'old-admin@example.test', 'existing-hash', 'Old Admin', 'admin')
    `).run();
    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, role)
      VALUES ('existing-agent', 'agent@example.test', 'agent-hash', 'Existing Agent', 'agent')
    `).run();

    assert.throws(
      () => configureLocalAdmin(db, {
        name: "My Admin",
        email: "AGENT@example.test",
        password: "A-new-local-password-2026",
      }),
      /already belongs to another account/,
    );
    assert.equal(db.prepare("SELECT full_name FROM users WHERE id = 'existing-admin'").get()?.full_name, "Old Admin");
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM users").get()?.count, 2);
  } finally {
    db.close();
  }
});

test("refuses to update when multiple admins exist without changing CRM records", () => {
  const db = createDatabase();
  try {
    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, role)
      VALUES ('admin-one', 'admin-one@example.test', 'admin-one-hash', 'Admin One', 'admin')
    `).run();
    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, role)
      VALUES ('admin-two', 'admin-two@example.test', 'admin-two-hash', 'Admin Two', 'admin')
    `).run();
    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, role)
      VALUES ('existing-agent', 'agent@example.test', 'agent-hash', 'Existing Agent', 'agent')
    `).run();
    db.prepare(`
      INSERT INTO leads (
        id, full_name, normalized_name, source, property_type, assigned_to, created_by
      ) VALUES ('existing-lead', 'Existing Lead', 'existing lead', 'website', 'rental',
        'existing-agent', 'admin-one')
    `).run();
    db.prepare(`
      INSERT INTO lead_stage_history (id, lead_id, from_stage, to_stage, changed_by, note)
      VALUES ('existing-history', 'existing-lead', NULL, 'new', 'admin-one', 'Lead created')
    `).run();
    const before = snapshotCrmRecords(db);

    assert.throws(
      () => configureLocalAdmin(db, {
        name: "Replacement Admin",
        email: "replacement@example.test",
        password: "A-new-local-password-2026",
      }),
      /Multiple admin accounts exist/,
    );
    assert.deepEqual(snapshotCrmRecords(db), before);
  } finally {
    db.close();
  }
});

test("rejects missing and invalid admin inputs without changing CRM records", () => {
  const db = createDatabase();
  try {
    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, role)
      VALUES ('existing-admin', 'admin@example.test', 'admin-hash', 'Existing Admin', 'admin')
    `).run();
    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, role)
      VALUES ('existing-agent', 'agent@example.test', 'agent-hash', 'Existing Agent', 'agent')
    `).run();
    db.prepare(`
      INSERT INTO leads (
        id, full_name, normalized_name, source, property_type, assigned_to, created_by
      ) VALUES ('existing-lead', 'Existing Lead', 'existing lead', 'website', 'rental',
        'existing-agent', 'existing-admin')
    `).run();
    db.prepare(`
      INSERT INTO lead_stage_history (id, lead_id, from_stage, to_stage, changed_by, note)
      VALUES ('existing-history', 'existing-lead', NULL, 'new', 'existing-admin', 'Lead created')
    `).run();
    const before = snapshotCrmRecords(db);
    const validInput: LocalAdminInput = {
      name: "New Admin",
      email: "new-admin@example.test",
      password: "A-new-local-password-2026",
    };
    const invalidInputs: LocalAdminInput[] = [
      { ...validInput, name: undefined },
      { ...validInput, email: undefined },
      { ...validInput, password: undefined },
      { ...validInput, name: "A" },
      { ...validInput, email: "not-an-email" },
      { ...validInput, password: "short" },
      { ...validInput, password: "x".repeat(73) },
    ];

    for (const input of invalidInputs) {
      assert.throws(
        () => configureLocalAdmin(db, input),
        /Cannot configure the local admin/,
      );
      assert.deepEqual(snapshotCrmRecords(db), before);
    }
  } finally {
    db.close();
  }
});
