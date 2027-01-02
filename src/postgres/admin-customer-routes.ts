import express, { type Response } from "express";
import { z } from "zod";
import type { Pool, QueryResultRow } from "pg";
import { allowRoles, authenticate } from "../auth";

const customerCursorSchema = z.object({
  createdAt: z.string().datetime({ offset: true }),
  id: z.string().uuid(),
}).strict();

const listQuerySchema = z.object({
  search: z.string().trim().min(1).max(120).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().min(1).max(512).regex(/^[A-Za-z0-9_-]+$/).optional(),
}).strict();

type CustomerDirectoryRow = QueryResultRow & {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  createdAt: string;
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

function decodeCursor(value: string): z.infer<typeof customerCursorSchema> | undefined {
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    return undefined;
  }
  const parsed = customerCursorSchema.safeParse(decoded);
  return parsed.success ? parsed.data : undefined;
}

function encodeCursor(customer: Pick<CustomerDirectoryRow, "id" | "createdAt">): string {
  return Buffer.from(JSON.stringify({
    id: customer.id,
    createdAt: customer.createdAt,
  }), "utf8").toString("base64url");
}

export function createAdminCustomerRouter(pool: Pool, jwtSecret: string) {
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
      res.status(400).json({ error: "Invalid customer cursor" });
      return;
    }

    const conditions: string[] = [];
    const values: unknown[] = [];
    if (parsed.data.search) {
      values.push(parsed.data.search);
      const searchParameter = `$${values.length}`;
      conditions.push(
        `(strpos(lower(full_name), lower(${searchParameter})) > 0
          OR strpos(lower(email), lower(${searchParameter})) > 0
          OR strpos(lower(COALESCE(phone, '')), lower(${searchParameter})) > 0)`,
      );
    }
    if (cursor) {
      values.push(cursor.createdAt, cursor.id);
      conditions.push(`(created_at, id) < ($${values.length - 1}::timestamptz, $${values.length}::text)`);
    }
    values.push(parsed.data.limit + 1);

    const result = await pool.query<CustomerDirectoryRow>(
      `SELECT id, full_name AS "fullName", email, phone,
        to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"
       FROM customers
       ${conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""}
       ORDER BY created_at DESC, id DESC
       LIMIT $${values.length}`,
      values,
    );
    const hasMore = result.rows.length > parsed.data.limit;
    const customers = result.rows.slice(0, parsed.data.limit);
    const lastCustomer = customers.at(-1);

    res.json({
      customers,
      pagination: {
        limit: parsed.data.limit,
        hasMore,
        nextCursor: hasMore && lastCustomer ? encodeCursor(lastCustomer) : null,
      },
    });
  });

  return router;
}
