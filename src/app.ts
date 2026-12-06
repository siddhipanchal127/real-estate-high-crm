import bcrypt from "bcryptjs";
import type Database from "better-sqlite3";
import express, { type NextFunction, type Request, type Response } from "express";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { allowRoles, authenticate, roles, signToken, type Role } from "./auth";

const stages = [
  "new",
  "contacted",
  "qualified",
  "viewing_scheduled",
  "offer_made",
  "negotiation",
  "won",
  "lost",
] as const;

const transitions: Record<(typeof stages)[number], readonly string[]> = {
  new: ["contacted", "lost"],
  contacted: ["qualified", "viewing_scheduled", "lost"],
  qualified: ["viewing_scheduled", "offer_made", "lost"],
  viewing_scheduled: ["qualified", "offer_made", "lost"],
  offer_made: ["negotiation", "won", "lost"],
  negotiation: ["offer_made", "won", "lost"],
  won: [],
  lost: [],
};

const bcryptPasswordSchema = z.string().refine(
  (value) => Buffer.byteLength(value, "utf8") <= 72,
  "Password must not exceed bcrypt's 72-byte limit",
);

const loginSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: bcryptPasswordSchema.min(1),
});

const newPasswordSchema = bcryptPasswordSchema.min(12);
const budgetSchema = z.number().int().nonnegative().refine(
  Number.isSafeInteger,
  "Budget must be a safe integer",
);

const leadSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254).optional(),
  phone: z.string().trim().min(7).max(40).refine(
    (value) => value.replace(/\D/g, "").length >= 7,
    "Phone number must contain at least seven digits",
  ).optional(),
  source: z.enum(["website", "referral", "phone", "walk_in", "portal", "social", "other"]),
  propertyType: z.enum(["rental", "resale"]),
  preferredArea: z.string().trim().max(120).optional(),
  postalCode: z.string().trim().max(20).optional(),
  budgetMin: budgetSchema.optional(),
  budgetMax: budgetSchema.optional(),
  notes: z.string().trim().max(2000).optional(),
  assignedTo: z.string().uuid().optional(),
}).refine(
  (lead) => lead.email || lead.phone || lead.preferredArea,
  { message: "Provide an email, phone, or preferred area to identify the lead" },
).refine(
  (lead) => lead.budgetMin === undefined || lead.budgetMax === undefined || lead.budgetMax >= lead.budgetMin,
  { message: "budgetMax must be greater than or equal to budgetMin" },
);

const stageSchema = z.object({
  stage: z.enum(stages),
  note: z.string().trim().max(500).optional(),
});

const userSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: newPasswordSchema,
  role: z.enum(roles),
});

const credentialsSchema = z.object({
  currentPassword: bcryptPasswordSchema.min(1),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()).optional(),
  newPassword: newPasswordSchema.optional(),
}).refine(
  (credentials) => credentials.email !== undefined || credentials.newPassword !== undefined,
  { message: "Provide a new email or password" },
);

function normalizedPhone(phone: string | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 7 ? digits : null;
}

function normalizedName(name: string): string {
  return name.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

function normalizedArea(area: string | undefined): string | null {
  return area?.trim().toLocaleLowerCase().replace(/\s+/g, " ") || null;
}

function validationError(res: Response, error: z.ZodError): void {
  res.status(400).json({
    error: "Validation failed",
    details: error.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    })),
  });
}

function canAccessLead(
  db: Database.Database,
  userId: string,
  role: Role,
  leadId: string,
): boolean {
  if (role === "admin" || role === "manager") return true;
  const lead = db.prepare("SELECT assigned_to FROM leads WHERE id = ?").get(leadId) as
    | { assigned_to: string }
    | undefined;
  return lead?.assigned_to === userId;
}

export function createApp(db: Database.Database, jwtSecret: string) {
  const app = express();
  app.use(express.json({ limit: "32kb" }));

  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

  app.post("/api/auth/login", (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return validationError(res, parsed.error);
    const user = db.prepare(
      "SELECT id, email, password_hash, full_name, role FROM users WHERE email = ?",
    ).get(parsed.data.email) as
      | { id: string; email: string; password_hash: string; full_name: string; role: Role }
      | undefined;
    if (!user || !bcrypt.compareSync(parsed.data.password, user.password_hash)) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }
    res.json({
      token: signToken(user.id, user.role, jwtSecret),
      user: { id: user.id, email: user.email, fullName: user.full_name, role: user.role },
    });
  });

  const requireAuth = authenticate(jwtSecret);

  app.get("/api/auth/me", requireAuth, (req, res) => {
    const user = db.prepare(
      "SELECT id, email, full_name, role FROM users WHERE id = ?",
    ).get(req.auth?.userId) as
      | { id: string; email: string; full_name: string; role: Role }
      | undefined;
    if (!user) {
      res.status(401).json({ error: "User account no longer exists" });
      return;
    }
    res.json({ id: user.id, email: user.email, fullName: user.full_name, role: user.role });
  });

  app.patch("/api/auth/credentials", requireAuth, (req, res, next) => {
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) return validationError(res, parsed.error);
    const user = db.prepare(
      "SELECT id, email, password_hash FROM users WHERE id = ?",
    ).get(req.auth!.userId) as
      | { id: string; email: string; password_hash: string }
      | undefined;
    if (!user) {
      res.status(401).json({ error: "User account no longer exists" });
      return;
    }
    if (!bcrypt.compareSync(parsed.data.currentPassword, user.password_hash)) {
      res.status(401).json({ error: "Current password is incorrect" });
      return;
    }

    const email = parsed.data.email ?? user.email;
    const passwordHash = parsed.data.newPassword
      ? bcrypt.hashSync(parsed.data.newPassword, 12)
      : user.password_hash;
    try {
      db.prepare("UPDATE users SET email = ?, password_hash = ? WHERE id = ?")
        .run(email, passwordHash, user.id);
      res.json({ email });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/users", requireAuth, allowRoles("admin", "manager"), (_req, res) => {
    const users = db.prepare(
      "SELECT id, email, full_name AS fullName, role, created_at AS createdAt FROM users ORDER BY full_name",
    ).all();
    res.json({ users });
  });

  app.post("/api/users", requireAuth, allowRoles("admin"), (req, res, next) => {
    const parsed = userSchema.safeParse(req.body);
    if (!parsed.success) return validationError(res, parsed.error);
    const user = parsed.data;
    const id = randomUUID();
    try {
      db.prepare(
        "INSERT INTO users (id, email, password_hash, full_name, role) VALUES (?, ?, ?, ?, ?)",
      ).run(id, user.email, bcrypt.hashSync(user.password, 12), user.fullName, user.role);
      res.status(201).json({ user: { id, email: user.email, fullName: user.fullName, role: user.role } });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/leads", requireAuth, (req, res) => {
    const stage = req.query.stage;
    if (stage !== undefined && (typeof stage !== "string" || !stages.includes(stage as (typeof stages)[number]))) {
      res.status(400).json({ error: "Invalid pipeline stage" });
      return;
    }
    const filters: string[] = [];
    const params: unknown[] = [];
    if (req.auth?.role === "agent") {
      filters.push("assigned_to = ?");
      params.push(req.auth.userId);
    }
    if (typeof stage === "string") {
      filters.push("stage = ?");
      params.push(stage);
    }
    const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
    const leads = db.prepare(`
      SELECT id, full_name AS fullName, email, phone, source, property_type AS propertyType,
        preferred_area AS preferredArea, postal_code AS postalCode,
        budget_min AS budgetMin, budget_max AS budgetMax, notes, stage,
        assigned_to AS assignedTo, created_by AS createdBy,
        created_at AS createdAt, updated_at AS updatedAt
      FROM leads ${where} ORDER BY created_at DESC
    `).all(...params);
    res.json({ leads });
  });

  app.post("/api/leads", requireAuth, (req, res, next) => {
    const parsed = leadSchema.safeParse(req.body);
    if (!parsed.success) return validationError(res, parsed.error);
    const input = parsed.data;
    const email = input.email?.toLowerCase() ?? null;
    const phone = normalizedPhone(input.phone);
    const area = normalizedArea(input.preferredArea);
    const assignedTo = input.assignedTo ?? req.auth!.userId;
    if (req.auth?.role === "agent" && assignedTo !== req.auth.userId) {
      res.status(403).json({ error: "Agents can only assign leads to themselves" });
      return;
    }
    const assignee = db.prepare("SELECT id FROM users WHERE id = ?").get(assignedTo);
    if (!assignee) {
      res.status(400).json({ error: "Assigned user does not exist" });
      return;
    }

    try {
      const createLead = db.transaction(() => {
        let duplicate: { id: string; matchReason: string } | undefined;
        if (email) {
          const match = db.prepare(
            "SELECT id FROM leads WHERE normalized_email = ? ORDER BY created_at LIMIT 1",
          ).get(email) as { id: string } | undefined;
          if (match) duplicate = { id: match.id, matchReason: "email" };
        }
        if (!duplicate && phone) {
          const match = db.prepare(
            "SELECT id FROM leads WHERE normalized_phone = ? ORDER BY created_at LIMIT 1",
          ).get(phone) as { id: string } | undefined;
          if (match) duplicate = { id: match.id, matchReason: "phone" };
        }
        if (!duplicate && !email && !phone && area) {
          const match = db.prepare(`
            SELECT id FROM leads
            WHERE normalized_email IS NULL AND normalized_phone IS NULL
              AND normalized_name = ? AND normalized_area = ? AND property_type = ?
            ORDER BY created_at LIMIT 1
          `).get(normalizedName(input.fullName), area, input.propertyType) as { id: string } | undefined;
          if (match) duplicate = { id: match.id, matchReason: "name_area_property_type" };
        }
        if (duplicate) return { duplicate };
        const id = randomUUID();
        db.prepare(`
          INSERT INTO leads (
            id, full_name, normalized_name, email, normalized_email, phone, normalized_phone, source,
            property_type, preferred_area, normalized_area, postal_code, budget_min,
            budget_max, notes, assigned_to, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          id,
          input.fullName,
          normalizedName(input.fullName),
          email,
          email,
          input.phone ?? null,
          phone,
          input.source,
          input.propertyType,
          input.preferredArea ?? null,
          area,
          input.postalCode ?? null,
          input.budgetMin ?? null,
          input.budgetMax ?? null,
          input.notes ?? "",
          assignedTo,
          req.auth!.userId,
        );
        db.prepare(`
          INSERT INTO lead_stage_history (id, lead_id, from_stage, to_stage, changed_by, note)
          VALUES (?, ?, NULL, 'new', ?, 'Lead created')
        `).run(randomUUID(), id, req.auth!.userId);
        return { id };
      }).immediate();

      if ("duplicate" in createLead && createLead.duplicate) {
        const duplicateOf = canAccessLead(
          db,
          req.auth!.userId,
          req.auth!.role,
          createLead.duplicate.id,
        )
          ? createLead.duplicate
          : { matchReason: createLead.duplicate.matchReason };
        res.status(409).json({ error: "Duplicate lead", duplicateOf });
        return;
      }
      res.status(201).json({ id: createLead.id, stage: "new" });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/leads/:leadId", requireAuth, (req, res) => {
    const lead = db.prepare(`
      SELECT id, full_name AS fullName, email, phone, source, property_type AS propertyType,
        preferred_area AS preferredArea, postal_code AS postalCode,
        budget_min AS budgetMin, budget_max AS budgetMax, notes, stage,
        assigned_to AS assignedTo, created_by AS createdBy,
        created_at AS createdAt, updated_at AS updatedAt
      FROM leads WHERE id = ?
    `).get(req.params.leadId) as { id: string } | undefined;
    if (!lead) {
      res.status(404).json({ error: "Lead not found" });
      return;
    }
    if (!canAccessLead(db, req.auth!.userId, req.auth!.role, lead.id)) {
      res.status(403).json({ error: "Insufficient permissions" });
      return;
    }
    res.json({ lead });
  });

  app.get("/api/leads/:leadId/history", requireAuth, (req, res) => {
    const exists = db.prepare("SELECT id FROM leads WHERE id = ?").get(req.params.leadId) as
      | { id: string }
      | undefined;
    if (!exists) {
      res.status(404).json({ error: "Lead not found" });
      return;
    }
    if (!canAccessLead(db, req.auth!.userId, req.auth!.role, exists.id)) {
      res.status(403).json({ error: "Insufficient permissions" });
      return;
    }
    const history = db.prepare(`
      SELECT h.id, h.from_stage AS fromStage, h.to_stage AS toStage, h.note,
        h.changed_at AS changedAt, u.full_name AS changedBy
      FROM lead_stage_history h JOIN users u ON u.id = h.changed_by
      WHERE h.lead_id = ? ORDER BY h.changed_at, h.rowid
    `).all(exists.id);
    res.json({ history });
  });

  app.patch("/api/leads/:leadId/stage", requireAuth, (req, res) => {
    const parsed = stageSchema.safeParse(req.body);
    if (!parsed.success) return validationError(res, parsed.error);
    const lead = db.prepare("SELECT id, stage FROM leads WHERE id = ?").get(req.params.leadId) as
      | { id: string; stage: (typeof stages)[number] }
      | undefined;
    if (!lead) {
      res.status(404).json({ error: "Lead not found" });
      return;
    }
    if (!canAccessLead(db, req.auth!.userId, req.auth!.role, lead.id)) {
      res.status(403).json({ error: "Insufficient permissions" });
      return;
    }
    if (!transitions[lead.stage].includes(parsed.data.stage)) {
      res.status(409).json({ error: `Cannot move a ${lead.stage} lead to ${parsed.data.stage}` });
      return;
    }
    const updateStage = db.transaction(() => {
      db.prepare("UPDATE leads SET stage = ?, updated_at = datetime('now') WHERE id = ?")
        .run(parsed.data.stage, lead.id);
      db.prepare(`
        INSERT INTO lead_stage_history (id, lead_id, from_stage, to_stage, changed_by, note)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        randomUUID(),
        lead.id,
        lead.stage,
        parsed.data.stage,
        req.auth!.userId,
        parsed.data.note ?? "",
      );
    });
    updateStage();
    res.json({ id: lead.id, fromStage: lead.stage, stage: parsed.data.stage });
  });

  app.use(express.static(path.resolve(process.cwd(), "web")));
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof Error && "type" in err && err.type === "entity.too.large") {
      res.status(413).json({ error: "Request body exceeds the 32 KB limit" });
      return;
    }
    if (err instanceof SyntaxError && "status" in err && err.status === 400) {
      res.status(400).json({ error: "Malformed JSON body" });
      return;
    }
    if (err instanceof Error && "code" in err && err.code === "SQLITE_CONSTRAINT_UNIQUE") {
      res.status(409).json({ error: "A record with that unique value already exists" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}
