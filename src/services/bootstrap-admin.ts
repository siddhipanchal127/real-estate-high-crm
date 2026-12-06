import bcrypt from "bcryptjs";
import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { z } from "zod";

const bootstrapSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(12).refine(
    (value) => Buffer.byteLength(value, "utf8") <= 72,
    "Bootstrap password must not exceed bcrypt's 72-byte limit",
  ),
});

export interface BootstrapAdminInput {
  name: string | undefined;
  email: string | undefined;
  password: string | undefined;
}

export function bootstrapAdmin(db: Database.Database, input: BootstrapAdminInput): boolean {
  const bootstrap = db.transaction(() => {
    const userCount = db.prepare("SELECT COUNT(*) AS count FROM users").get() as { count: number };
    if (userCount.count > 0) return false;

    const parsed = bootstrapSchema.safeParse(input);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message).join("; ");
      throw new Error(`Cannot start without a valid first admin: ${details}`);
    }

    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, role)
      VALUES (?, ?, ?, ?, 'admin')
    `).run(
      randomUUID(),
      parsed.data.email,
      bcrypt.hashSync(parsed.data.password, 12),
      parsed.data.name,
    );
    return true;
  });

  return bootstrap.immediate();
}
