import { randomUUID } from "node:crypto";
import express, { type Response } from "express";
import { z } from "zod";
import type { Pool, PoolClient, QueryResultRow } from "pg";
import { allowRoles, authenticate } from "../auth";
import { inTransaction } from "./db";

const bookingStatuses = [
  "pending",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
  "rejected",
] as const;
const bookingStatusSchema = z.enum(bookingStatuses);
const bookingIdSchema = z.string().min(1).max(200);
const bookingCursorSchema = z.object({
  bookingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }),
  id: bookingIdSchema,
}).strict();

const listQuerySchema = z.object({
  search: z.string().trim().min(1).max(120).optional(),
  status: bookingStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().min(1).max(512).regex(/^[A-Za-z0-9_-]+$/).optional(),
}).strict();

const decisionSchema = z.object({
  decision: z.enum(["approve", "reject"]),
}).strict();

type BookingListRow = QueryResultRow & {
  id: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string | null;
  propertyName: string;
  propertyAddress: string;
  bookingDate: string;
  amountMinor: string;
  currency: string;
  status: z.infer<typeof bookingStatusSchema>;
  createdAt: string;
  updatedAt: string;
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

function decodeCursor(value: string): z.infer<typeof bookingCursorSchema> | undefined {
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    return undefined;
  }
  const parsed = bookingCursorSchema.safeParse(decoded);
  return parsed.success ? parsed.data : undefined;
}

function encodeCursor(booking: Pick<BookingListRow, "id" | "bookingDate">): string {
  return Buffer.from(JSON.stringify({
    id: booking.id,
    bookingDate: booking.bookingDate,
  }), "utf8").toString("base64url");
}

export function createAdminBookingRouter(pool: Pool, jwtSecret: string) {
  const router = express.Router();
  router.use((_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  router.use(authenticate(jwtSecret), allowRoles("admin", "manager"));

  router.get("/", async (req, res) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) return validationError(res, parsed.error);

    const cursor = parsed.data.cursor ? decodeCursor(parsed.data.cursor) : undefined;
    if (parsed.data.cursor && !cursor) {
      res.status(400).json({ error: "Invalid booking cursor" });
      return;
    }

    const conditions: string[] = [];
    const values: unknown[] = [];
    if (parsed.data.status) {
      values.push(parsed.data.status);
      conditions.push(`b.status = $${values.length}`);
    }
    if (parsed.data.search) {
      values.push(parsed.data.search);
      const searchParameter = `$${values.length}`;
      conditions.push(
        `(strpos(lower(c.full_name), lower(${searchParameter})) > 0
          OR strpos(lower(c.email), lower(${searchParameter})) > 0
          OR strpos(lower(COALESCE(c.phone, '')), lower(${searchParameter})) > 0
          OR strpos(lower(b.property_name), lower(${searchParameter})) > 0
          OR strpos(lower(b.property_address), lower(${searchParameter})) > 0)`,
      );
    }
    if (cursor) {
      values.push(cursor.bookingDate, cursor.id);
      conditions.push(`(b.booking_date, b.id) < ($${values.length - 1}::date, $${values.length}::text)`);
    }
    values.push(parsed.data.limit + 1);

    const result = await pool.query<BookingListRow>(
      `SELECT b.id, b.customer_id AS "customerId",
        c.full_name AS "customerName", c.email AS "customerEmail", c.phone AS "customerPhone",
        b.property_name AS "propertyName", b.property_address AS "propertyAddress",
        b.booking_date::text AS "bookingDate", b.amount_minor::text AS "amountMinor",
        b.currency, b.status,
        to_char(b.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt",
        to_char(b.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updatedAt"
       FROM bookings b
       JOIN customers c ON c.id = b.customer_id
       ${conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""}
       ORDER BY b.booking_date DESC, b.id DESC
       LIMIT $${values.length}`,
      values,
    );
    const hasMore = result.rows.length > parsed.data.limit;
    const bookings = result.rows.slice(0, parsed.data.limit);
    const lastBooking = bookings.at(-1);

    res.json({
      bookings,
      pagination: {
        limit: parsed.data.limit,
        hasMore,
        nextCursor: hasMore && lastBooking ? encodeCursor(lastBooking) : null,
      },
    });
  });

  router.patch("/:bookingId/decision", async (req, res, next) => {
    const parsedBookingId = bookingIdSchema.safeParse(req.params.bookingId);
    if (!parsedBookingId.success) return validationError(res, parsedBookingId.error);

    const parsedDecision = decisionSchema.safeParse(req.body);
    if (!parsedDecision.success) return validationError(res, parsedDecision.error);

    const staff = req.auth;
    if (!staff || (staff.role !== "admin" && staff.role !== "manager")) {
      res.status(401).json({ error: "Staff authentication required" });
      return;
    }

    try {
      const result = await inTransaction(pool, async (client: PoolClient) => {
        const currentResult = await client.query<
          QueryResultRow & { id: string; customer_id: string; status: string }
        >(
          "SELECT id, customer_id, status FROM bookings WHERE id = $1 FOR UPDATE",
          [parsedBookingId.data],
        );
        const current = currentResult.rows[0];
        if (!current) return { kind: "not_found" as const };
        if (current.status !== "pending") return { kind: "conflict" as const };

        const status = parsedDecision.data.decision === "approve" ? "confirmed" : "rejected";
        const updatedResult = await client.query<
          QueryResultRow & { id: string; status: string; updatedAt: Date }
        >(
          `UPDATE bookings
           SET status = $2, updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND status = 'pending'
           RETURNING id, status, updated_at AS "updatedAt"`,
          [parsedBookingId.data, status],
        );
        const updated = updatedResult.rows[0];
        if (!updated) return { kind: "conflict" as const };

        await client.query(
          `INSERT INTO booking_status_events (
             id, booking_id, customer_id, staff_actor_id, staff_role_at_time,
             action, from_status, to_status
           ) VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7)`,
          [
            randomUUID(),
            current.id,
            current.customer_id,
            staff.userId,
            staff.role,
            parsedDecision.data.decision,
            status,
          ],
        );
        return { kind: "decided" as const, booking: updated };
      });

      if (result.kind === "not_found") {
        res.status(404).json({ error: "Booking not found" });
        return;
      }
      if (result.kind === "conflict") {
        res.status(409).json({ error: "Only pending bookings can be decided" });
        return;
      }
      res.json({
        booking: result.booking,
        decision: parsedDecision.data.decision,
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
