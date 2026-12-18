import { createHash } from "node:crypto";
import { randomUUID } from "node:crypto";
import express, { type Request, type Response } from "express";
import { z } from "zod";
import type { Pool, PoolClient, QueryResultRow } from "pg";
import {
  authenticateCustomer,
  CustomerAuthError,
  loginCustomer,
  registerCustomer,
} from "./customer-auth";
import { inTransaction } from "./db";

const requestIdSchema = z.string().uuid();
const supportCategorySchema = z.enum(["booking", "payment", "property", "other"]);
const supportStatusSchema = z.enum(["open", "in_progress", "resolved"]);
const PDF_MAX_BYTES = 25 * 1024 * 1024;
const PDF_HEADER = Buffer.from("%PDF-", "ascii");
const PDF_EOF = Buffer.from("%%EOF", "ascii");

const profilePatchSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().min(7).max(40).refine(
    (value) => value.replace(/\D/g, "").length >= 7,
    "Phone number must contain at least seven digits",
  ).nullable().optional(),
  addressLine: z.string().trim().min(1).max(500).nullable().optional(),
}).strict().refine(
  (profile) => Object.values(profile).some((value) => value !== undefined),
  { message: "Provide at least one profile field to update" },
);

const supportRequestSchema = z.object({
  subject: z.string().trim().min(1).max(200),
  category: supportCategorySchema,
  message: z.string().trim().min(1).max(10000),
}).strict();

const supportMessageSchema = z.object({
  message: z.string().trim().min(1).max(10000),
}).strict();

type CustomerProfileRow = QueryResultRow & {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  addressLine: string | null;
  createdAt: Date;
  updatedAt: Date;
};

type SupportRequestRow = QueryResultRow & {
  id: string;
  customer_id: string;
  status: z.infer<typeof supportStatusSchema>;
};

type InvoiceDocumentRow = QueryResultRow & {
  invoice_id: string;
  pdf_bytes: Buffer;
  sha256: string;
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

function customerAuthError(res: Response, error: unknown): boolean {
  if (!(error instanceof CustomerAuthError)) return false;
  res.status(error.statusCode).json({
    error: error.message,
    ...(error.details ? { details: error.details } : {}),
  });
  return true;
}

function parseRequestId(res: Response, value: string): string | undefined {
  const parsed = requestIdSchema.safeParse(value);
  if (!parsed.success) {
    validationError(res, parsed.error);
    return undefined;
  }
  return parsed.data;
}

function hasValidPdfContent(bytes: unknown, expectedSha256: string): bytes is Buffer {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0 || bytes.length > PDF_MAX_BYTES) return false;

  const header = bytes.subarray(0, Math.min(bytes.length, 1024));
  const footer = bytes.subarray(Math.max(0, bytes.length - 1024));
  if (!header.includes(PDF_HEADER) || !footer.includes(PDF_EOF)) return false;

  return createHash("sha256").update(bytes).digest("hex") === expectedSha256;
}

function ensureCustomerId(req: Request, res: Response): string | undefined {
  const customerId = req.customerAuth?.customerId;
  if (!customerId) {
    res.status(401).json({ error: "Customer authentication required" });
    return undefined;
  }
  return customerId;
}

export function createCustomerRouter(pool: Pool, jwtSecret: string) {
  const router = express.Router();

  router.post("/register", async (req, res, next) => {
    try {
      const session = await registerCustomer(pool, req.body, jwtSecret);
      res.status(201).json(session);
    } catch (error) {
      if (!customerAuthError(res, error)) next(error);
    }
  });

  router.post("/login", async (req, res, next) => {
    try {
      const session = await loginCustomer(pool, req.body, jwtSecret);
      res.json(session);
    } catch (error) {
      if (!customerAuthError(res, error)) next(error);
    }
  });

  router.use(authenticateCustomer(jwtSecret));

  router.get("/me", async (req, res) => {
    const customerId = ensureCustomerId(req, res);
    if (!customerId) return;

    const result = await pool.query<CustomerProfileRow>(
      `SELECT id, full_name AS "fullName", email, phone,
        address_line AS "addressLine", created_at AS "createdAt",
        updated_at AS "updatedAt"
       FROM customers
       WHERE id = $1`,
      [customerId],
    );
    const customer = result.rows[0];
    if (!customer) {
      res.status(401).json({ error: "Customer account no longer exists" });
      return;
    }
    res.json({ customer });
  });

  router.patch("/me", async (req, res) => {
    const customerId = ensureCustomerId(req, res);
    if (!customerId) return;

    const parsed = profilePatchSchema.safeParse(req.body);
    if (!parsed.success) return validationError(res, parsed.error);

    const { fullName, phone, addressLine } = parsed.data;
    const result = await pool.query<CustomerProfileRow>(
      `UPDATE customers
       SET full_name = COALESCE($2, full_name),
           phone = CASE WHEN $3 THEN $4 ELSE phone END,
           address_line = CASE WHEN $5 THEN $6 ELSE address_line END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING id, full_name AS "fullName", email, phone,
         address_line AS "addressLine", created_at AS "createdAt",
         updated_at AS "updatedAt"`,
      [
        customerId,
        fullName ?? null,
        Object.hasOwn(parsed.data, "phone"),
        phone ?? null,
        Object.hasOwn(parsed.data, "addressLine"),
        addressLine ?? null,
      ],
    );
    const customer = result.rows[0];
    if (!customer) {
      res.status(401).json({ error: "Customer account no longer exists" });
      return;
    }
    res.json({ customer });
  });

  router.get("/bookings", async (req, res) => {
    const customerId = ensureCustomerId(req, res);
    if (!customerId) return;

    const result = await pool.query(
      `SELECT id, property_name AS "propertyName", property_address AS "propertyAddress",
        booking_date AS "bookingDate", amount_minor AS "amountMinor", currency, status,
        created_at AS "createdAt", updated_at AS "updatedAt"
       FROM bookings
       WHERE customer_id = $1
       ORDER BY booking_date DESC, id`,
      [customerId],
    );
    res.json({ bookings: result.rows });
  });

  router.get("/invoices", async (req, res) => {
    const customerId = ensureCustomerId(req, res);
    if (!customerId) return;

    const result = await pool.query(
      `SELECT i.id, i.invoice_number AS "invoiceNumber", i.issue_date AS "issueDate",
        i.due_date AS "dueDate", i.amount_minor AS "amountMinor", i.currency,
        i.payment_status AS "paymentStatus",
        EXISTS (
          SELECT 1
          FROM invoice_documents d
          WHERE d.invoice_id = i.id AND d.customer_id = i.customer_id
        ) AS "hasDocument"
       FROM invoices i
       WHERE i.customer_id = $1
       ORDER BY i.issue_date DESC, i.id`,
      [customerId],
    );
    res.json({ invoices: result.rows });
  });

  router.get("/invoices/:invoiceId/download", async (req, res) => {
    const customerId = ensureCustomerId(req, res);
    if (!customerId) return;

    const invoiceId = parseRequestId(res, req.params.invoiceId);
    if (!invoiceId) return;

    const result = await pool.query<InvoiceDocumentRow>(
      `SELECT d.invoice_id, d.pdf_bytes, d.sha256
       FROM invoice_documents d
       JOIN invoices i
         ON i.id = d.invoice_id AND i.customer_id = d.customer_id
       WHERE d.invoice_id = $1 AND d.customer_id = $2 AND i.customer_id = $2`,
      [invoiceId, customerId],
    );
    const document = result.rows[0];
    if (!document || !hasValidPdfContent(document.pdf_bytes, document.sha256)) {
      res.status(404).json({ error: "Invoice document not found" });
      return;
    }

    res
      .status(200)
      .set({
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="invoice-${invoiceId}.pdf"`,
        "Content-Length": String(document.pdf_bytes.length),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
      })
      .send(document.pdf_bytes);
  });

  router.get("/support", async (req, res) => {
    const customerId = ensureCustomerId(req, res);
    if (!customerId) return;

    const result = await pool.query(
      `SELECT r.id, r.subject, r.category, r.status, r.created_at AS "createdAt",
        r.updated_at AS "updatedAt", r.resolved_at AS "resolvedAt",
        (
          SELECT m.message
          FROM support_messages m
          WHERE m.support_request_id = r.id AND m.customer_id = r.customer_id
          ORDER BY m.created_at DESC, m.id DESC
          LIMIT 1
        ) AS "latestMessage"
       FROM support_requests r
       WHERE r.customer_id = $1
       ORDER BY r.updated_at DESC, r.id`,
      [customerId],
    );
    res.json({ requests: result.rows });
  });

  router.post("/support", async (req, res, next) => {
    const customerId = ensureCustomerId(req, res);
    if (!customerId) return;

    const parsed = supportRequestSchema.safeParse(req.body);
    if (!parsed.success) return validationError(res, parsed.error);

    try {
      const created = await inTransaction(pool, async (client: PoolClient) => {
        const requestId = randomUUID();
        const messageId = randomUUID();
        const eventId = randomUUID();
        const requestResult = await client.query(
          `INSERT INTO support_requests (id, customer_id, subject, category)
           VALUES ($1, $2, $3, $4)
           RETURNING id, subject, category, status, created_at AS "createdAt",
             updated_at AS "updatedAt", resolved_at AS "resolvedAt"`,
          [requestId, customerId, parsed.data.subject, parsed.data.category],
        );
        const messageResult = await client.query(
          `INSERT INTO support_messages (
             id, support_request_id, customer_id, author_type,
             customer_author_id, message
           ) VALUES ($1, $2, $3, 'customer', $3, $4)
           RETURNING id, author_type AS "authorType", message, created_at AS "createdAt"`,
          [messageId, requestId, customerId, parsed.data.message],
        );
        await client.query(
          `INSERT INTO support_request_events (
             id, support_request_id, customer_id, actor_type,
             customer_actor_id, from_status, to_status
           ) VALUES ($1, $2, $3, 'customer', $3, NULL, 'open')`,
          [eventId, requestId, customerId],
        );
        return {
          request: requestResult.rows[0],
          message: messageResult.rows[0],
        };
      });

      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  });

  router.get("/support/:requestId", async (req, res) => {
    const customerId = ensureCustomerId(req, res);
    if (!customerId) return;

    const requestId = parseRequestId(res, req.params.requestId);
    if (!requestId) return;

    const requestResult = await pool.query(
      `SELECT id, subject, category, status, created_at AS "createdAt",
        updated_at AS "updatedAt", resolved_at AS "resolvedAt"
       FROM support_requests
       WHERE id = $1 AND customer_id = $2`,
      [requestId, customerId],
    );
    const supportRequest = requestResult.rows[0];
    if (!supportRequest) {
      res.status(404).json({ error: "Support request not found" });
      return;
    }

    const messages = await pool.query(
      `SELECT id, author_type AS "authorType", message, created_at AS "createdAt"
       FROM support_messages
       WHERE support_request_id = $1 AND customer_id = $2
       ORDER BY created_at, id`,
      [requestId, customerId],
    );
    res.json({ request: supportRequest, messages: messages.rows });
  });

  router.post("/support/:requestId/messages", async (req, res, next) => {
    const customerId = ensureCustomerId(req, res);
    if (!customerId) return;

    const requestId = parseRequestId(res, req.params.requestId);
    if (!requestId) return;
    const parsed = supportMessageSchema.safeParse(req.body);
    if (!parsed.success) return validationError(res, parsed.error);

    try {
      const message = await inTransaction(pool, async (client: PoolClient) => {
        const requestResult = await client.query<SupportRequestRow>(
          `SELECT id, customer_id, status
           FROM support_requests
           WHERE id = $1 AND customer_id = $2
           FOR UPDATE`,
          [requestId, customerId],
        );
        if (!requestResult.rows[0]) return undefined;

        const result = await client.query(
          `INSERT INTO support_messages (
             id, support_request_id, customer_id, author_type,
             customer_author_id, message
           ) VALUES ($1, $2, $3, 'customer', $3, $4)
           RETURNING id, author_type AS "authorType", message, created_at AS "createdAt"`,
          [randomUUID(), requestId, customerId, parsed.data.message],
        );
        await client.query(
          `UPDATE support_requests
           SET updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND customer_id = $2`,
          [requestId, customerId],
        );
        return result.rows[0];
      });

      if (!message) {
        res.status(404).json({ error: "Support request not found" });
        return;
      }
      res.status(201).json({ message });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
