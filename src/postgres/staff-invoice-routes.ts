import { randomUUID } from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import type { Pool, PoolClient, QueryResultRow } from "pg";
import { allowRoles, authenticate } from "../auth";
import { calculatePdfSha256, MAX_INVOICE_PDF_BYTES } from "./invoice-documents";
import { inTransaction } from "./db";

const requestIdSchema = z.string().uuid();

export function createStaffInvoiceRouter(pool: Pool, jwtSecret: string) {
  const router = express.Router();
  router.use(authenticate(jwtSecret), allowRoles("admin", "manager"));

  router.post(
    "/:invoiceId/document",
    express.raw({ type: () => true, limit: MAX_INVOICE_PDF_BYTES }),
    async (req, res, next) => {
      const contentType = req.get("content-type")
        ?.split(";", 1)[0]
        ?.trim()
        .toLowerCase();
      if (contentType !== "application/pdf") {
        res.status(415).json({ error: "Content-Type must be application/pdf" });
        return;
      }

      const parsedInvoiceId = requestIdSchema.safeParse(req.params.invoiceId);
      if (!parsedInvoiceId.success) {
        res.status(400).json({ error: "Invoice ID must be a UUID" });
        return;
      }

      const pdfBytes = req.body;
      const sha256 = calculatePdfSha256(pdfBytes);
      if (!sha256 || !Buffer.isBuffer(pdfBytes)) {
        res.status(400).json({ error: "A valid PDF document is required" });
        return;
      }

      const uploadedByStaffId = req.auth?.userId;
      if (!uploadedByStaffId) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      try {
        const result = await inTransaction(pool, async (client: PoolClient) => {
          const invoiceResult = await client.query<
            QueryResultRow & { customer_id: string }
          >(
            "SELECT customer_id FROM invoices WHERE id = $1 FOR UPDATE",
            [parsedInvoiceId.data],
          );
          const invoice = invoiceResult.rows[0];
          if (!invoice) return { kind: "not_found" as const };

          const inserted = await client.query<QueryResultRow & { id: string }>(
            `INSERT INTO invoice_documents (
               id, invoice_id, customer_id, pdf_bytes, sha256, uploaded_by_staff_id
             ) VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (invoice_id) DO NOTHING
             RETURNING id`,
            [
              randomUUID(),
              parsedInvoiceId.data,
              invoice.customer_id,
              pdfBytes,
              sha256,
              uploadedByStaffId,
            ],
          );
          if (!inserted.rows[0]) return { kind: "duplicate" as const };

          return { kind: "stored" as const };
        });

        if (result.kind === "not_found") {
          res.status(404).json({ error: "Invoice not found" });
          return;
        }
        if (result.kind === "duplicate") {
          res.status(409).json({ error: "An invoice document already exists" });
          return;
        }
        res.status(201).json({ invoiceId: parsedInvoiceId.data, uploaded: true });
      } catch (error) {
        next(error);
      }
    },
  );

  router.use((
    error: unknown,
    _req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    if (
      typeof error === "object" &&
      error !== null &&
      "type" in error &&
      error.type === "entity.too.large"
    ) {
      res.status(413).json({ error: "PDF exceeds the 25 MiB limit" });
      return;
    }
    next(error);
  });

  return router;
}
