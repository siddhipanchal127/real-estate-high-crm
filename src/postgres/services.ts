import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Pool } from "pg";
import { inTransaction } from "./db";

const BOOTSTRAP_LOCK_ID = 719204682;
const SEED_LOCK_ID = 719204683;
const DEMO_PROPERTY_SEED_LOCK_ID = 719204684;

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

export async function bootstrapAdmin(pool: Pool, input: BootstrapAdminInput): Promise<boolean> {
  return inTransaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock($1)", [BOOTSTRAP_LOCK_ID]);
    const userCount = await client.query<{ count: string }>("SELECT COUNT(*) AS count FROM users");
    if (Number(userCount.rows[0]?.count ?? 0) > 0) return false;

    const parsed = bootstrapSchema.safeParse(input);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => issue.message).join("; ");
      throw new Error(`Cannot start without a valid first admin: ${details}`);
    }

    await client.query(
      `INSERT INTO users (id, email, password_hash, full_name, role)
       VALUES ($1, $2, $3, $4, 'admin')`,
      [
        randomUUID(),
        parsed.data.email,
        bcrypt.hashSync(parsed.data.password, 12),
        parsed.data.name,
      ],
    );
    return true;
  });
}

export async function seedDatabase(pool: Pool, environment: string): Promise<void> {
  if (environment !== "development" && environment !== "test") {
    throw new Error("Demo accounts can only be seeded in development or test");
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("Demo accounts cannot be seeded in production");
  }

  await inTransaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock($1)", [SEED_LOCK_ID]);
    const users = [
      { email: "admin@realestatehigh.test", name: "Riya Shah", role: "admin" },
      { email: "manager@realestatehigh.test", name: "Aarav Mehta", role: "manager" },
      { email: "agent@realestatehigh.test", name: "Anika Rao", role: "agent" },
    ] as const;
    const userIds = new Map<string, string>();

    for (const user of users) {
      const byEmail = await client.query<{ id: string }>(
        "SELECT id FROM users WHERE email = $1",
        [user.email],
      );
      let existingId = byEmail.rows[0]?.id;
      if (!existingId) {
        const byRole = await client.query<{ id: string }>(
          "SELECT id FROM users WHERE role = $1 ORDER BY created_at, id LIMIT 1",
          [user.role],
        );
        existingId = byRole.rows[0]?.id;
      }
      if (!existingId) {
        existingId = randomUUID();
        await client.query(
          `INSERT INTO users (id, email, password_hash, full_name, role)
           VALUES ($1, $2, $3, $4, $5)`,
          [existingId, user.email, bcrypt.hashSync("DemoPass123!", 12), user.name, user.role],
        );
      }
      userIds.set(user.email, existingId);
    }

    const agentId = userIds.get("agent@realestatehigh.test")!;
    const countResult = await client.query<{ count: string }>("SELECT COUNT(*) AS count FROM leads");
    if (Number(countResult.rows[0]?.count ?? 0) !== 0) return;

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
      await client.query(
        `INSERT INTO leads (
          id, full_name, normalized_name, email, normalized_email, phone, normalized_phone, source,
          property_type, preferred_area, normalized_area, budget_min, budget_max,
          stage, assigned_to, created_by
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16
        )`,
        [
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
          userIds.get("admin@realestatehigh.test")!,
        ],
      );
      await client.query(
        `INSERT INTO lead_stage_history (id, lead_id, from_stage, to_stage, changed_by, note)
         VALUES ($1, $2, NULL, 'new', $3, 'Lead created')`,
        [randomUUID(), leadId, userIds.get("admin@realestatehigh.test")!],
      );
      await client.query(
        `INSERT INTO lead_stage_history (id, lead_id, from_stage, to_stage, changed_by, note)
         VALUES ($1, $2, 'new', $3, $4, 'Imported seed pipeline status')`,
        [randomUUID(), leadId, lead.stage, userIds.get("admin@realestatehigh.test")!],
      );
    }
  });
}

export async function seedDemoProperties(
  pool: Pool,
  environment: string,
): Promise<void> {
  if (environment !== "development" && environment !== "test") {
    throw new Error("Demo properties can only be seeded in development or test");
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("Demo properties cannot be seeded in production");
  }

  await inTransaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock($1)", [DEMO_PROPERTY_SEED_LOCK_ID]);
    const properties = [
      {
        id: "5fc40a2d-c95a-4999-9ba9-34d18743f0a1",
        slug: "demo-cedar-grove-residence",
        name: "DEMO - Cedar Grove Residence",
        description: "Illustrative family residence listing for development and test environments.",
        imagePath: "/properties/demo-cedar-grove.webp",
        address: "DEMO ADDRESS - Whitefield, Bengaluru",
        priceMinor: "1850000000",
        currency: "INR",
      },
      {
        id: "a0b29fce-25cb-4812-8b2a-812f316b48d2",
        slug: "demo-lakeview-apartment",
        name: "DEMO - Lakeview Apartment",
        description: "Illustrative premium apartment listing for development and test environments.",
        imagePath: "/properties/demo-lakeview.webp",
        address: "DEMO ADDRESS - Powai, Mumbai",
        priceMinor: "1425000000",
        currency: "INR",
      },
      {
        id: "80b42c8e-5d6e-4e51-942e-2d4eb03a2d03",
        slug: "demo-garden-villa",
        name: "DEMO - Garden Villa",
        description: "Illustrative garden villa listing for development and test environments.",
        imagePath: "/properties/demo-garden-villa.webp",
        address: "DEMO ADDRESS - Sarjapur Road, Bengaluru",
        priceMinor: "2675000000",
        currency: "INR",
      },
    ] as const;

    for (const property of properties) {
      await client.query(
        `INSERT INTO properties (
          id, slug, name, description, image_path, address, price_minor, currency,
          is_published, is_available, is_demo
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, TRUE, TRUE)
        ON CONFLICT (id) DO NOTHING`,
        [
          property.id,
          property.slug,
          property.name,
          property.description,
          property.imagePath,
          property.address,
          property.priceMinor,
          property.currency,
        ],
      );
    }

  });
}
