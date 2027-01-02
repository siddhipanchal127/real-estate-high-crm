import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import type { Pool, QueryResultRow } from "pg";

export const CUSTOMER_JWT_AUDIENCE = "real-estate-high:customer";
export const CUSTOMER_JWT_ISSUER = "real-estate-high:customer-auth";

const bcryptPasswordSchema = z.string().min(1).refine(
  (value) => Buffer.byteLength(value, "utf8") <= 72,
  "Password must not exceed bcrypt's 72-byte limit",
);

const newPasswordSchema = bcryptPasswordSchema.min(12);

const normalizedEmailSchema = z.string()
  .trim()
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());

const phoneSchema = z.string().trim().min(7).max(40).refine(
  (value) => value.replace(/\D/g, "").length >= 7,
  "Phone number must contain at least seven digits",
);

const registrationSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: normalizedEmailSchema,
  password: newPasswordSchema,
  phone: phoneSchema.optional(),
}).strict();

const loginSchema = z.object({
  email: normalizedEmailSchema,
  password: bcryptPasswordSchema,
}).strict();

const customerClaimsSchema = z.object({
  sub: z.string().min(1),
  token_purpose: z.literal("customer"),
  iss: z.literal(CUSTOMER_JWT_ISSUER),
  aud: z.literal(CUSTOMER_JWT_AUDIENCE),
  iat: z.number().int(),
  exp: z.number().int(),
}).strict();

type CustomerRow = QueryResultRow & {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
};

type CustomerLoginRow = CustomerRow & {
  password_hash: string;
};

type ValidationDetail = {
  field: string;
  message: string;
};

export class CustomerAuthError extends Error {
  constructor(
    readonly statusCode: 400 | 401 | 409,
    message: string,
    readonly details?: ValidationDetail[],
  ) {
    super(message);
    this.name = "CustomerAuthError";
  }
}

export type CustomerIdentity = {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
};

export type CustomerSession = {
  token: string;
  customer: CustomerIdentity;
};

function validationError(error: z.ZodError): CustomerAuthError {
  return new CustomerAuthError(
    400,
    "Validation failed",
    error.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    })),
  );
}

function customerIdentity(row: CustomerRow): CustomerIdentity {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    phone: row.phone,
  };
}

function isNormalizedEmailConflict(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const databaseError = error as { code?: unknown; constraint?: unknown };
  return databaseError.code === "23505"
    && databaseError.constraint === "customers_normalized_email_key";
}

export function signCustomerToken(customerId: string, secret: string): string {
  return jwt.sign(
    { token_purpose: "customer" },
    secret,
    {
      algorithm: "HS256",
      subject: customerId,
      audience: CUSTOMER_JWT_AUDIENCE,
      issuer: CUSTOMER_JWT_ISSUER,
      expiresIn: "8h",
    },
  );
}

export function authenticateCustomer(secret: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const header = req.header("authorization");
    const token = header?.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) {
      res.status(401).json({ error: "Customer authentication required" });
      return;
    }

    try {
      const verified = jwt.verify(token, secret, {
        algorithms: ["HS256"],
        audience: CUSTOMER_JWT_AUDIENCE,
        issuer: CUSTOMER_JWT_ISSUER,
      });
      const parsed = customerClaimsSchema.safeParse(verified);
      if (!parsed.success) {
        res.status(401).json({ error: "Invalid customer authentication token" });
        return;
      }

      req.customerAuth = { customerId: parsed.data.sub };
      next();
    } catch (error) {
      if (error instanceof jwt.JsonWebTokenError) {
        res.status(401).json({ error: "Invalid or expired customer authentication token" });
        return;
      }
      next(error);
    }
  };
}

export async function registerCustomer(
  pool: Pool,
  input: unknown,
  secret: string,
): Promise<CustomerSession> {
  const parsed = registrationSchema.safeParse(input);
  if (!parsed.success) throw validationError(parsed.error);

  const id = randomUUID();
  const passwordHash = await bcrypt.hash(parsed.data.password, 12);
  let customer: CustomerIdentity;
  try {
    const result = await pool.query<CustomerRow>(
      `INSERT INTO customers (id, full_name, email, normalized_email, password_hash, phone)
       VALUES ($1, $2, $3, $3, $4, $5)
       RETURNING id, email, full_name, phone`,
      [id, parsed.data.fullName, parsed.data.email, passwordHash, parsed.data.phone ?? null],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Customer insert did not return a row");
    customer = customerIdentity(row);
  } catch (error) {
    if (isNormalizedEmailConflict(error)) {
      throw new CustomerAuthError(409, "A customer with that email already exists");
    }
    throw error;
  }

  return { customer, token: signCustomerToken(customer.id, secret) };
}

export async function loginCustomer(
  pool: Pool,
  input: unknown,
  secret: string,
): Promise<CustomerSession> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) throw validationError(parsed.error);

  const result = await pool.query<CustomerLoginRow>(
    `SELECT id, email, full_name, phone, password_hash
     FROM customers
     WHERE normalized_email = $1`,
    [parsed.data.email],
  );
  const row = result.rows[0];
  if (!row || !await bcrypt.compare(parsed.data.password, row.password_hash)) {
    throw new CustomerAuthError(401, "Invalid email or password");
  }

  const customer = customerIdentity(row);
  return { customer, token: signCustomerToken(customer.id, secret) };
}
