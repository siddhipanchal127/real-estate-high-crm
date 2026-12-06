import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";

export const roles = ["admin", "manager", "agent"] as const;
export type Role = (typeof roles)[number];

export interface TokenClaims {
  sub: string;
  role: Role;
}

export function signToken(userId: string, role: Role, secret: string): string {
  return jwt.sign({ role }, secret, { algorithm: "HS256", subject: userId, expiresIn: "8h" });
}

export function authenticate(secret: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const header = req.header("authorization");
    const token = header?.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    try {
      const claims = jwt.verify(token, secret, { algorithms: ["HS256"] }) as TokenClaims;
      if (typeof claims.sub !== "string" || !roles.includes(claims.role)) {
        res.status(401).json({ error: "Invalid authentication token" });
        return;
      }
      req.auth = { userId: claims.sub, role: claims.role };
      next();
    } catch {
      res.status(401).json({ error: "Invalid or expired authentication token" });
    }
  };
}

export function allowRoles(...allowed: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth || !allowed.includes(req.auth.role)) {
      res.status(403).json({ error: "Insufficient permissions" });
      return;
    }
    next();
  };
}
