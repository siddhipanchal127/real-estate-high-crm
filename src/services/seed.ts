import bcrypt from "bcryptjs";
import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";

export function seedDatabase(db: Database.Database): void {
  const users = [
    { email: "admin@realestatehigh.test", name: "Riya Shah", role: "admin" },
    { email: "manager@realestatehigh.test", name: "Aarav Mehta", role: "manager" },
    { email: "agent@realestatehigh.test", name: "Anika Rao", role: "agent" },
  ] as const;
  const userIds = new Map<string, string>();

  const seed = db.transaction(() => {
    for (const user of users) {
      let existing = db.prepare("SELECT id FROM users WHERE email = ?").get(user.email) as
        | { id: string }
        | undefined;
      if (!existing) {
        existing = db.prepare(
          "SELECT id FROM users WHERE role = ? ORDER BY created_at, id LIMIT 1",
        ).get(user.role) as { id: string } | undefined;
      }
      if (!existing) {
        const id = randomUUID();
        db.prepare(`
          INSERT INTO users (id, email, password_hash, full_name, role)
          VALUES (?, ?, ?, ?, ?)
        `).run(id, user.email, bcrypt.hashSync("DemoPass123!", 12), user.name, user.role);
        existing = { id };
      }
      userIds.set(user.email, existing.id);
    }

    const agentId = userIds.get("agent@realestatehigh.test")!;
    const count = db.prepare("SELECT COUNT(*) AS count FROM leads").get() as { count: number };
    if (count.count === 0) {
      const leads = [
        {
          name: "Mira Kapoor",
          email: "mira.kapoor@example.test",
          phone: "+91 98765 43210",
          source: "website",
          type: "rental",
          area: "Bandra West",
          min: 45000,
          max: 65000,
          stage: "contacted",
        },
        {
          name: "Dev Malhotra",
          email: "dev.malhotra@example.test",
          phone: "+91 98100 11223",
          source: "referral",
          type: "resale",
          area: "Powai",
          min: 12000000,
          max: 16000000,
          stage: "qualified",
        },
      ] as const;
      for (const lead of leads) {
        const leadId = randomUUID();
        db.prepare(`
          INSERT INTO leads (
            id, full_name, normalized_name, email, normalized_email, phone, normalized_phone, source,
            property_type, preferred_area, normalized_area, budget_min, budget_max,
            stage, assigned_to, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          leadId,
          lead.name,
          lead.name.toLowerCase().replace(/\s+/g, " ").trim(),
          lead.email,
          lead.email,
          lead.phone,
          lead.phone.replace(/\D/g, ""),
          lead.source,
          lead.type,
          lead.area,
          lead.area.toLowerCase(),
          lead.min,
          lead.max,
          lead.stage,
          agentId,
          userIds.get("admin@realestatehigh.test"),
        );
        db.prepare(`
          INSERT INTO lead_stage_history (id, lead_id, from_stage, to_stage, changed_by, note)
          VALUES (?, ?, NULL, 'new', ?, 'Lead created')
        `).run(randomUUID(), leadId, userIds.get("admin@realestatehigh.test"));
        db.prepare(`
          INSERT INTO lead_stage_history (id, lead_id, from_stage, to_stage, changed_by, note)
          VALUES (?, ?, 'new', ?, ?, 'Imported seed pipeline status')
        `).run(randomUUID(), leadId, lead.stage, userIds.get("admin@realestatehigh.test"));
      }
    }
  });

  seed();
}
