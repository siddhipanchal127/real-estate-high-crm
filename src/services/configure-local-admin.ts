import bcrypt from "bcryptjs";
import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { z } from "zod";

const localAdminSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(12).refine(
    (value) => Buffer.byteLength(value, "utf8") <= 72,
    "Password must not exceed bcrypt's 72-byte limit",
  ),
});

export interface LocalAdminInput {
  name: string | undefined;
  email: string | undefined;
  password: string | undefined;
}

export function configureLocalAdmin(db: Database.Database, input: LocalAdminInput): boolean {
  const parsed = localAdminSchema.safeParse(input);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => issue.message).join("; ");
    throw new Error(`Cannot configure the local admin: ${details}`);
  }

  const configure = db.transaction(() => {
    const admins = db.prepare("SELECT id FROM users WHERE role = 'admin'").all() as Array<{ id: string }>;
    if (admins.length > 1) {
      throw new Error("Multiple admin accounts exist; refusing to choose one automatically.");
    }

    const admin = admins[0];
    const matchingEmail = db.prepare(
      "SELECT id FROM users WHERE email = ? COLLATE NOCASE",
    ).get(parsed.data.email) as { id: string } | undefined;
    if (matchingEmail && matchingEmail.id !== admin?.id) {
      throw new Error("That email already belongs to another account; no records were changed.");
    }

    const passwordHash = bcrypt.hashSync(parsed.data.password, 12);
    if (admin) {
      db.prepare("UPDATE users SET email = ?, full_name = ?, password_hash = ? WHERE id = ?")
        .run(parsed.data.email, parsed.data.name, passwordHash, admin.id);
      return false;
    }

    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, role)
      VALUES (?, ?, ?, ?, 'admin')
    `).run(randomUUID(), parsed.data.email, passwordHash, parsed.data.name);
    return true;
  });

  return configure.immediate();
}
