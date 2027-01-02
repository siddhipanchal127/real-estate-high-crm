import { createHash } from "node:crypto";

export const MAX_INVOICE_PDF_BYTES = 25 * 1024 * 1024;

const PDF_HEADER = Buffer.from("%PDF-", "ascii");
const PDF_EOF = Buffer.from("%%EOF", "ascii");

export function calculatePdfSha256(bytes: unknown): string | undefined {
  if (
    !Buffer.isBuffer(bytes) ||
    bytes.length === 0 ||
    bytes.length > MAX_INVOICE_PDF_BYTES
  ) {
    return undefined;
  }

  const header = bytes.subarray(0, Math.min(bytes.length, 1024));
  const footer = bytes.subarray(Math.max(0, bytes.length - 1024));
  if (!header.includes(PDF_HEADER) || !footer.includes(PDF_EOF)) return undefined;

  return createHash("sha256").update(bytes).digest("hex");
}

export function hasValidPdfContent(
  bytes: unknown,
  expectedSha256: string,
): bytes is Buffer {
  const actualSha256 = calculatePdfSha256(bytes);
  return actualSha256 !== undefined && actualSha256 === expectedSha256;
}
