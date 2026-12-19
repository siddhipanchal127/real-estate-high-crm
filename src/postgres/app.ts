import bcrypt from "bcryptjs";
import express, { type NextFunction, type Request, type Response } from "express";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Pool, PoolClient, QueryResultRow } from "pg";
import { allowRoles, authenticate, roles, signToken, type Role } from "../auth";
import { createAdminCustomerRouter } from "./admin-customer-routes";
import { createAdminBookingRouter } from "./admin-booking-routes";
import { createCustomerRouter } from "./customer-routes";
import { createStaffInvoiceRouter } from "./staff-invoice-routes";
import { createStaffSupportRouter } from "./staff-support-routes";
import { inTransaction } from "./db";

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

type Stage = (typeof stages)[number];

const transitions: Record<Stage, readonly string[]> = {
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

type DateValue = Date | string;
type DbLeadRow = QueryResultRow & {
  id: string;
  budgetMin: string | null;
  budgetMax: string | null;
  createdAt: DateValue;
  updatedAt: DateValue;
};

type ApiLeadRow = Omit<DbLeadRow, "budgetMin" | "budgetMax" | "createdAt" | "updatedAt"> & {
  budgetMin: number | null;
  budgetMax: number | null;
  createdAt: string;
  updatedAt: string;
};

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

function formatTimestamp(value: DateValue): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error("PostgreSQL returned an invalid timestamp");
  return date.toISOString().slice(0, 19).replace("T", " ");
}

function safeBudget(value: string | null): number | null {
  if (value === null) return null;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error("PostgreSQL budget is outside JavaScript's safe integer range");
  }
  return parsed;
}

function normalizeLead(row: DbLeadRow): ApiLeadRow {
  return {
    ...row,
    budgetMin: safeBudget(row.budgetMin),
    budgetMax: safeBudget(row.budgetMax),
    createdAt: formatTimestamp(row.createdAt),
    updatedAt: formatTimestamp(row.updatedAt),
  };
}

async function canAccessLead(
  pool: Pool,
  userId: string,
  role: Role,
  leadId: string,
): Promise<boolean> {
  if (role === "admin" || role === "manager") return true;
  const lead = await pool.query<{ assigned_to: string }>(
    "SELECT assigned_to FROM leads WHERE id = $1",
    [leadId],
  );
  return lead.rows[0]?.assigned_to === userId;
}

function duplicateLockKeys(input: {
  email: string | null;
  phone: string | null;
  name: string;
  area: string | null;
  propertyType: string;
}): string[] {
  const keys: string[] = [];
  if (input.email) keys.push(`email:${input.email}`);
  if (input.phone) keys.push(`phone:${input.phone}`);
  if (!input.email && !input.phone && input.area) {
    keys.push(`fallback:${input.name}:${input.area}:${input.propertyType}`);
  }
  return keys.sort();
}

async function lockDuplicateKeys(client: PoolClient, keys: string[]): Promise<void> {
  for (const key of keys) {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [key]);
  }
}

export function createApp(pool: Pool, jwtSecret: string) {
  const app = express();
  app.use(express.json({ limit: "32kb" }));

  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
  app.use("/api/admin/customers", createAdminCustomerRouter(pool, jwtSecret));
  app.use("/api/admin/bookings", createAdminBookingRouter(pool, jwtSecret));
  app.use("/api/customer", createCustomerRouter(pool, jwtSecret));
  app.use("/api/staff/invoices", createStaffInvoiceRouter(pool, jwtSecret));
  app.use("/api/staff/support", createStaffSupportRouter(pool, jwtSecret));

  app.post("/api/auth/login", async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return validationError(res, parsed.error);
    const result = await pool.query<QueryResultRow & {
      id: string;
      email: string;
      password_hash: string;
      full_name: string;
      role: Role;
    }>(
      "SELECT id, email, password_hash, full_name, role FROM users WHERE email = $1",
      [parsed.data.email],
    );
    const user = result.rows[0];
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

  app.get("/api/auth/me", requireAuth, async (req, res) => {
    const result = await pool.query<QueryResultRow & {
      id: string;
      email: string;
      full_name: string;
      role: Role;
    }>(
      "SELECT id, email, full_name, role FROM users WHERE id = $1",
      [req.auth?.userId],
    );
    const user = result.rows[0];
    if (!user) {
      res.status(401).json({ error: "User account no longer exists" });
      return;
    }
    res.json({ id: user.id, email: user.email, fullName: user.full_name, role: user.role });
  });

  app.patch("/api/auth/credentials", requireAuth, async (req, res, next) => {
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) return validationError(res, parsed.error);
    const result = await pool.query<QueryResultRow & {
      id: string;
      email: string;
      password_hash: string;
    }>(
      "SELECT id, email, password_hash FROM users WHERE id = $1",
      [req.auth!.userId],
    );
    const user = result.rows[0];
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
      await pool.query(
        "UPDATE users SET email = $1, password_hash = $2 WHERE id = $3",
        [email, passwordHash, user.id],
      );
      res.json({ email });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/users", requireAuth, allowRoles("admin", "manager"), async (_req, res) => {
    const result = await pool.query(
      `SELECT id, email, full_name AS "fullName", role, created_at AS "createdAt"
       FROM users ORDER BY full_name`,
    );
    res.json({
      users: result.rows.map((user) => ({
        ...user,
        createdAt: formatTimestamp(user.createdAt as DateValue),
      })),
    });
  });

  app.post("/api/users", requireAuth, allowRoles("admin"), async (req, res, next) => {
    const parsed = userSchema.safeParse(req.body);
    if (!parsed.success) return validationError(res, parsed.error);
    const user = parsed.data;
    const id = randomUUID();
    try {
      await pool.query(
        "INSERT INTO users (id, email, password_hash, full_name, role) VALUES ($1, $2, $3, $4, $5)",
        [id, user.email, bcrypt.hashSync(user.password, 12), user.fullName, user.role],
      );
      res.status(201).json({ user: { id, email: user.email, fullName: user.fullName, role: user.role } });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/leads", requireAuth, async (req, res) => {
    const stage = req.query.stage;
    if (stage !== undefined && (typeof stage !== "string" || !stages.includes(stage as Stage))) {
      res.status(400).json({ error: "Invalid pipeline stage" });
      return;
    }
    const filters: string[] = [];
    const params: unknown[] = [];
    if (req.auth?.role === "agent") {
      params.push(req.auth.userId);
      filters.push(`assigned_to = $${params.length}`);
    }
    if (typeof stage === "string") {
      params.push(stage);
      filters.push(`stage = $${params.length}`);
    }
    const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
    const result = await pool.query<DbLeadRow>(
      `SELECT id, full_name AS "fullName", email, phone, source,
        property_type AS "propertyType", preferred_area AS "preferredArea",
        postal_code AS "postalCode", budget_min AS "budgetMin", budget_max AS "budgetMax",
        notes, stage, assigned_to AS "assignedTo", created_by AS "createdBy",
        created_at AS "createdAt", updated_at AS "updatedAt"
       FROM leads ${where} ORDER BY created_at DESC`,
      params,
    );
    res.json({ leads: result.rows.map(normalizeLead) });
  });

  app.post("/api/leads", requireAuth, async (req, res, next) => {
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
    const assignee = await pool.query("SELECT id FROM users WHERE id = $1", [assignedTo]);
    if (!assignee.rowCount) {
      res.status(400).json({ error: "Assigned user does not exist" });
      return;
    }

    try {
      const created = await inTransaction(pool, async (client) => {
        await lockDuplicateKeys(client, duplicateLockKeys({
          email,
          phone,
          name: normalizedName(input.fullName),
          area,
          propertyType: input.propertyType,
        }));

        let duplicate: { id: string; matchReason: string } | undefined;
        if (email) {
          const match = await client.query<{ id: string }>(
            "SELECT id FROM leads WHERE normalized_email = $1 ORDER BY created_at, id LIMIT 1",
            [email],
          );
          if (match.rows[0]) duplicate = { id: match.rows[0].id, matchReason: "email" };
        }
        if (!duplicate && phone) {
          const match = await client.query<{ id: string }>(
            "SELECT id FROM leads WHERE normalized_phone = $1 ORDER BY created_at, id LIMIT 1",
            [phone],
          );
          if (match.rows[0]) duplicate = { id: match.rows[0].id, matchReason: "phone" };
        }
        if (!duplicate && !email && !phone && area) {
          const match = await client.query<{ id: string }>(
            `SELECT id FROM leads
             WHERE normalized_email IS NULL AND normalized_phone IS NULL
               AND normalized_name = $1 AND normalized_area = $2 AND property_type = $3
             ORDER BY created_at, id LIMIT 1`,
            [normalizedName(input.fullName), area, input.propertyType],
          );
          if (match.rows[0]) duplicate = { id: match.rows[0].id, matchReason: "name_area_property_type" };
        }
        if (duplicate) return { duplicate };

        const id = randomUUID();
        await client.query(
          `INSERT INTO leads (
            id, full_name, normalized_name, email, normalized_email, phone, normalized_phone, source,
            property_type, preferred_area, normalized_area, postal_code, budget_min,
            budget_max, notes, assigned_to, created_by
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17
          )`,
          [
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
          ],
        );
        await client.query(
          `INSERT INTO lead_stage_history (id, lead_id, from_stage, to_stage, changed_by, note)
           VALUES ($1, $2, NULL, 'new', $3, 'Lead created')`,
          [randomUUID(), id, req.auth!.userId],
        );
        return { id };
      });

      if ("duplicate" in created && created.duplicate) {
        const duplicateOf = await canAccessLead(
          pool,
          req.auth!.userId,
          req.auth!.role,
          created.duplicate.id,
        )
          ? created.duplicate
          : { matchReason: created.duplicate.matchReason };
        res.status(409).json({ error: "Duplicate lead", duplicateOf });
        return;
      }
      res.status(201).json({ id: created.id, stage: "new" });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/leads/:leadId", requireAuth, async (req, res) => {
    const result = await pool.query<DbLeadRow>(
      `SELECT id, full_name AS "fullName", email, phone, source,
        property_type AS "propertyType", preferred_area AS "preferredArea",
        postal_code AS "postalCode", budget_min AS "budgetMin", budget_max AS "budgetMax",
        notes, stage, assigned_to AS "assignedTo", created_by AS "createdBy",
        created_at AS "createdAt", updated_at AS "updatedAt"
       FROM leads WHERE id = $1`,
      [req.params.leadId],
    );
    const lead = result.rows[0];
    if (!lead) {
      res.status(404).json({ error: "Lead not found" });
      return;
    }
    if (!await canAccessLead(pool, req.auth!.userId, req.auth!.role, lead.id)) {
      res.status(403).json({ error: "Insufficient permissions" });
      return;
    }
    res.json({ lead: normalizeLead(lead) });
  });

  app.get("/api/leads/:leadId/history", requireAuth, async (req, res) => {
    const exists = await pool.query<{ id: string }>(
      "SELECT id FROM leads WHERE id = $1",
      [req.params.leadId],
    );
    const lead = exists.rows[0];
    if (!lead) {
      res.status(404).json({ error: "Lead not found" });
      return;
    }
    if (!await canAccessLead(pool, req.auth!.userId, req.auth!.role, lead.id)) {
      res.status(403).json({ error: "Insufficient permissions" });
      return;
    }
    const history = await pool.query(
      `SELECT h.id, h.from_stage AS "fromStage", h.to_stage AS "toStage", h.note,
        h.changed_at AS "changedAt", u.full_name AS "changedBy"
       FROM lead_stage_history h JOIN users u ON u.id = h.changed_by
       WHERE h.lead_id = $1 ORDER BY h.changed_at, h.history_order`,
      [lead.id],
    );
    res.json({
      history: history.rows.map((item) => ({
        ...item,
        changedAt: formatTimestamp(item.changedAt as DateValue),
      })),
    });
  });

  app.patch("/api/leads/:leadId/stage", requireAuth, async (req, res, next) => {
    const parsed = stageSchema.safeParse(req.body);
    if (!parsed.success) return validationError(res, parsed.error);

    try {
      const result = await inTransaction(pool, async (client) => {
        const leadResult = await client.query<{
          id: string;
          stage: Stage;
          assigned_to: string;
        }>(
          "SELECT id, stage, assigned_to FROM leads WHERE id = $1 FOR UPDATE",
          [req.params.leadId],
        );
        const lead = leadResult.rows[0];
        if (!lead) return { kind: "not_found" as const };
        if (req.auth!.role === "agent" && lead.assigned_to !== req.auth!.userId) {
          return { kind: "forbidden" as const };
        }
        if (!transitions[lead.stage].includes(parsed.data.stage)) {
          return { kind: "invalid_transition" as const, stage: lead.stage };
        }

        await client.query(
          "UPDATE leads SET stage = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2",
          [parsed.data.stage, lead.id],
        );
        await client.query(
          `INSERT INTO lead_stage_history (id, lead_id, from_stage, to_stage, changed_by, note)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            randomUUID(),
            lead.id,
            lead.stage,
            parsed.data.stage,
            req.auth!.userId,
            parsed.data.note ?? "",
          ],
        );
        return { kind: "updated" as const, id: lead.id, fromStage: lead.stage };
      });

      if (result.kind === "not_found") {
        res.status(404).json({ error: "Lead not found" });
        return;
      }
      if (result.kind === "forbidden") {
        res.status(403).json({ error: "Insufficient permissions" });
        return;
      }
      if (result.kind === "invalid_transition") {
        res.status(409).json({ error: `Cannot move a ${result.stage} lead to ${parsed.data.stage}` });
        return;
      }
      res.json({ id: result.id, fromStage: result.fromStage, stage: parsed.data.stage });
    } catch (error) {
      next(error);
    }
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
    if (err instanceof Error && "code" in err && err.code === "23505") {
      res.status(409).json({ error: "A record with that unique value already exists" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}
