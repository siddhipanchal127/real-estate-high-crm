import type { Role } from "../auth";

declare global {
  namespace Express {
    interface Request {
      auth?: {
        userId: string;
        role: Role;
      };
      customerAuth?: {
        customerId: string;
      };
    }
  }
}

export {};
