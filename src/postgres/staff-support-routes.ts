import { randomUUID } from "node:crypto";
import express, { type Request, type Response } from "express";
import { z } from "zod";
import type { Pool, PoolClient, QueryResultRow } from "pg";
import { allowRoles, authenticate } from "../auth";
import { inTransaction } from "./db";

const requestIdSchema = z.string().uuid();
const supportStatusSchema = z.enum(["open", "in_progress", "resolved"]);

const listQuerySchema = z.object({
  status: supportStatusSchema.optional(),
}).strict();

const updateRequestSchema = z.object({
  status: supportStatusSchema.optional(),
  staffResponse: z.string().trim().min(1).max(10000).optional(),
}).strict().refine(
  (update) => update.status !== undefined || update.staffResponse !== undefined,
  { message: "Provide a status update or staff response" },
);

type SupportRequestRow = QueryResultRow & {
  id: string;
  customer_id: string;
  status: z.infer<typeof supportStatusSchema>;
  subject: string;
  category: string;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
};

function validationError(res: Response, error: z.ZodError): void {
  res.status(400).json({
    error: "Validation failed",
    details: error.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    })),
  });
}

function parseRequestId(res: Response, value: string): string | undefined {
  const parsed = requestIdSchema.safeParse(value);
  if (!parsed.success) {
    validationError(res, parsed.error);
    return undefined;
  }
  return parsed.data;
}

function staffIdentity(req: Request, res: Response): { userId: string; role: "admin" | "manager" } | undefined {
  const staff = req.auth;
  if (!staff || (staff.role !== "admin" && staff.role !== "manager")) {
    res.status(403).json({ error: "Insufficient permissions" });
    return undefined;
  }
  return { userId: staff.userId, role: staff.role };
}

export function createStaffSupportRouter(pool: Pool, jwtSecret: string) {
  const router = express.Router();
  router.use(authenticate(jwtSecret), allowRoles("admin", "manager"));

  router.get("/", async (req, res) => {
    const staff = staffIdentity(req, res);
    if (!staff) return;

    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) return validationError(res, parsed.error);

    const result = await pool.query(
      `SELECT r.id, r.subject, r.category, r.status, r.created_at AS "createdAt",
        r.updated_at AS "updatedAt", r.resolved_at AS "resolvedAt",
        c.full_name AS "customerName", c.email AS "customerEmail",
        (
          SELECT m.message
          FROM support_messages m
          WHERE m.support_request_id = r.id AND m.customer_id = r.customer_id
          ORDER BY m.created_at DESC, m.id DESC
          LIMIT 1
        ) AS "latestMessage"
       FROM support_requests r
       JOIN customers c ON c.id = r.customer_id
       ${parsed.data.status ? "WHERE r.status = $1" : ""}
       ORDER BY r.updated_at DESC, r.id`,
      parsed.data.status ? [parsed.data.status] : [],
    );
    res.json({ requests: result.rows });
  });

  router.get("/:requestId", async (req, res) => {
    const staff = staffIdentity(req, res);
    if (!staff) return;

    const requestId = parseRequestId(res, req.params.requestId);
    if (!requestId) return;

    const requestResult = await pool.query<SupportRequestRow & {
      customerName: string;
      customerEmail: string;
    }>(
      `SELECT r.id, r.customer_id, r.subject, r.category, r.status,
        r.created_at AS "createdAt", r.updated_at AS "updatedAt",
        r.resolved_at AS "resolvedAt", c.full_name AS "customerName",
        c.email AS "customerEmail"
       FROM support_requests r
       JOIN customers c ON c.id = r.customer_id
       WHERE r.id = $1`,
      [requestId],
    );
    const supportRequest = requestResult.rows[0];
    if (!supportRequest) {
      res.status(404).json({ error: "Support request not found" });
      return;
    }

    const messages = await pool.query(
      `SELECT m.id, m.author_type AS "authorType", m.message,
        m.staff_role_at_time AS "staffRoleAtTime", m.created_at AS "createdAt",
        CASE
          WHEN m.author_type = 'customer' THEN customer_author.full_name
          ELSE staff_author.full_name
        END AS "authorName"
       FROM support_messages m
       LEFT JOIN customers customer_author ON customer_author.id = m.customer_author_id
       LEFT JOIN users staff_author ON staff_author.id = m.staff_author_id
       WHERE m.support_request_id = $1 AND m.customer_id = $2
       ORDER BY m.created_at, m.id`,
      [requestId, supportRequest.customer_id],
    );
    const events = await pool.query(
      `SELECT e.id, e.actor_type AS "actorType", e.from_status AS "fromStatus",
        e.to_status AS "toStatus", e.staff_role_at_time AS "staffRoleAtTime",
        e.created_at AS "createdAt",
        CASE
          WHEN e.actor_type = 'customer' THEN customer_actor.full_name
          ELSE staff_actor.full_name
        END AS "actorName"
       FROM support_request_events e
       LEFT JOIN customers customer_actor ON customer_actor.id = e.customer_actor_id
       LEFT JOIN users staff_actor ON staff_actor.id = e.staff_actor_id
       WHERE e.support_request_id = $1 AND e.customer_id = $2
       ORDER BY e.created_at, e.id`,
      [requestId, supportRequest.customer_id],
    );
    res.json({ request: supportRequest, messages: messages.rows, events: events.rows });
  });

  router.patch("/:requestId", async (req, res, next) => {
    const staff = staffIdentity(req, res);
    if (!staff) return;

    const requestId = parseRequestId(res, req.params.requestId);
    if (!requestId) return;
    const parsed = updateRequestSchema.safeParse(req.body);
    if (!parsed.success) return validationError(res, parsed.error);

    try {
      const result = await inTransaction(pool, async (client: PoolClient) => {
        const currentResult = await client.query<SupportRequestRow>(
          `SELECT id, customer_id, status, subject, category,
            created_at AS "createdAt", updated_at AS "updatedAt",
            resolved_at AS "resolvedAt"
           FROM support_requests
           WHERE id = $1
           FOR UPDATE`,
          [requestId],
        );
        const current = currentResult.rows[0];
        if (!current) return undefined;

        const nextStatus = parsed.data.status ?? current.status;
        const statusChanged = nextStatus !== current.status;
        let updatedRequest = current;
        if (statusChanged) {
          const updated = await client.query<SupportRequestRow>(
            `UPDATE support_requests
             SET status = $2,
                 resolved_at = CASE WHEN $2 = 'resolved' THEN CURRENT_TIMESTAMP ELSE NULL END,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1
             RETURNING id, customer_id, status, subject, category,
               created_at AS "createdAt", updated_at AS "updatedAt",
               resolved_at AS "resolvedAt"`,
            [requestId, nextStatus],
          );
          const row = updated.rows[0];
          if (!row) throw new Error("Support request update did not return a row");
          updatedRequest = row;

          await client.query(
            `INSERT INTO support_request_events (
               id, support_request_id, customer_id, actor_type,
               staff_actor_id, staff_role_at_time, from_status, to_status
             ) VALUES ($1, $2, $3, 'staff', $4, $5, $6, $7)`,
            [
              randomUUID(),
              requestId,
              current.customer_id,
              staff.userId,
              staff.role,
              current.status,
              nextStatus,
            ],
          );
        } else if (parsed.data.staffResponse !== undefined) {
          const updated = await client.query<SupportRequestRow>(
            `UPDATE support_requests
             SET updated_at = CURRENT_TIMESTAMP
             WHERE id = $1
             RETURNING id, customer_id, status, subject, category,
               created_at AS "createdAt", updated_at AS "updatedAt",
               resolved_at AS "resolvedAt"`,
            [requestId],
          );
          const row = updated.rows[0];
          if (!row) throw new Error("Support request update did not return a row");
          updatedRequest = row;
        }

        let response;
        if (parsed.data.staffResponse !== undefined) {
          const inserted = await client.query(
            `INSERT INTO support_messages (
               id, support_request_id, customer_id, author_type,
               staff_author_id, staff_role_at_time, message
             ) VALUES ($1, $2, $3, 'staff', $4, $5, $6)
             RETURNING id, author_type AS "authorType", message,
               staff_role_at_time AS "staffRoleAtTime",
               created_at AS "createdAt"`,
            [
              randomUUID(),
              requestId,
              current.customer_id,
              staff.userId,
              staff.role,
              parsed.data.staffResponse,
            ],
          );
          response = inserted.rows[0];
        }

        return { request: updatedRequest, response };
      });

      if (!result) {
        res.status(404).json({ error: "Support request not found" });
        return;
      }
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
