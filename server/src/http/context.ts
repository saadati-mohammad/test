import type { NextFunction, Request, Response } from "express";
import type { AuthService, SessionUser } from "../services/auth.js";
import { forbidden, unauthorized } from "./errors.js";

export interface RequestContext {
  requestId: string;
  user: SessionUser | null;
  auth: AuthService;
}

declare module "express-serve-static-core" {
  interface Request {
    ctx: RequestContext;
  }
}

export function attachContext(auth: AuthService) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const token = req.cookies?.["rayanai_session"] as string | undefined;
    const header = req.headers.authorization;
    const bearer = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
    const user = await auth.resolveSession(bearer ?? token).catch(() => null);
    req.ctx = { requestId: req.id as string, user, auth };
    next();
  };
}

export function requireAuth(req: Request): SessionUser {
  const user = req.ctx?.user;
  if (!user) throw unauthorized();
  return user;
}

export function requireAdmin(req: Request): SessionUser {
  const user = requireAuth(req);
  if (user.role !== "admin") throw forbidden("این بخش فقط برای مدیران سیستم است");
  return user;
}

export function requireWorkspaceRole(req: Request, roles: Array<"owner" | "admin" | "member">): SessionUser {
  const user = requireAuth(req);
  if (!roles.includes(user.workspaceRole)) {
    throw forbidden("دسترسی لازم برای این عملیات در فضای کاری را نداری");
  }
  return user;
}
