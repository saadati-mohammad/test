import { Router } from "express";
import { randomUUID } from "node:crypto";
import type { DbClient } from "../db/index.js";
import type { AuthService, SessionUser } from "../services/auth.js";
import { SESSION_COOKIE } from "../services/auth.js";
import type { AppConfig } from "../config.js";
import { parseOrThrow, registerSchema, loginSchema, updateProfileSchema } from "../http/validation.js";
import { conflict, unauthorized, badRequest } from "../http/errors.js";
import { hashPassword, validatePasswordStrength, verifyPassword } from "../http/password.js";
import { requireAuth } from "../http/context.js";
import { writeAudit } from "../services/audit.js";
import { loadRuntimeSettings } from "../services/runtime-settings.js";

export interface AuthDeps {
  db: DbClient;
  auth: AuthService;
  config: AppConfig;
}

function publicUser(user: SessionUser) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    plan: user.plan,
    workspace: {
      id: user.workspaceId,
      name: user.workspaceName,
      role: user.workspaceRole,
    },
    usage: {
      tokensUsed: user.tokensUsed,
      monthlyTokenQuota: user.monthlyTokenQuota,
    },
  };
}

export function setSessionCookie(config: AppConfig, token: string, expiresAt: Date) {
  return {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: "lax" as const,
    path: "/",
    expires: expiresAt,
  };
}

export function createAuthRouter({ db, auth, config }: AuthDeps): Router {
  const router = Router();

  router.post("/register", async (req, res) => {
    const runtime = await loadRuntimeSettings(db);
    if (!runtime.access.registrationOpen) {
      throw badRequest("ثبت‌نام در این سایت موقتاً بسته است.");
    }
    const body = parseOrThrow(registerSchema, req.body);
    const pwError = validatePasswordStrength(body.password);
    if (pwError) throw badRequest(pwError);

    const existing = await db.query<{ id: string }>(
      `SELECT id FROM users WHERE email = $1`,
      [body.email],
    );
    if (existing.rows.length > 0) throw conflict("این ایمیل قبلاً ثبت شده است");

    const userId = randomUUID();
    const workspaceId = randomUUID();
    const passwordHash = await hashPassword(body.password);

    await db.query("BEGIN");
    try {
      await db.query(
        `INSERT INTO users (id, email, name, password_hash, role, plan)
         VALUES ($1, $2, $3, $4, 'member', 'free')`,
        [userId, body.email, body.name, passwordHash],
      );
      await db.query(
        `INSERT INTO workspaces (id, name, slug, plan, created_by)
         VALUES ($1, $2, $3, 'free', $4)`,
        [workspaceId, `فضای کاری ${body.name}`, `ws-${userId.slice(0, 8)}`, userId],
      );
      await db.query(
        `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')`,
        [workspaceId, userId],
      );
      await db.query("COMMIT");
    } catch (err) {
      await db.query("ROLLBACK");
      throw err;
    }

    const session = await auth.createSession(userId, {
      userAgent: req.headers["user-agent"],
      ip: req.ip,
    });
    res.cookie(SESSION_COOKIE, session.token, setSessionCookie(config, session.token, session.expiresAt));
    await writeAudit(db, { actorUserId: userId, action: "auth.register", ip: req.ip });

    const user = await auth.resolveSession(session.token);
    res.status(201).json({ user: user ? publicUser(user) : null });
  });

  router.post("/login", async (req, res) => {
    const body = parseOrThrow(loginSchema, req.body);
    const { rows } = await db.query<{
      id: string;
      password_hash: string | null;
      status: string;
    }>(`SELECT id, password_hash, status FROM users WHERE email = $1`, [body.email]);

    const row = rows[0];
    // پیام یکسان برای جلوگیری از افشای وجود ایمیل
    const invalid = unauthorized("ایمیل یا رمز عبور اشتباه است");
    if (!row || !row.password_hash) throw invalid;
    const ok = await verifyPassword(body.password, row.password_hash);
    if (!ok) throw invalid;
    if (row.status !== "active") throw unauthorized("حساب کاربری غیرفعال شده است");

    const session = await auth.createSession(row.id, {
      userAgent: req.headers["user-agent"],
      ip: req.ip,
    });
    res.cookie(SESSION_COOKIE, session.token, setSessionCookie(config, session.token, session.expiresAt));
    await writeAudit(db, { actorUserId: row.id, action: "auth.login", ip: req.ip });

    const user = await auth.resolveSession(session.token);
    res.json({ user: user ? publicUser(user) : null });
  });

  router.post("/logout", async (req, res) => {
    const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
    if (token) await auth.revokeSession(token);
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    res.status(204).end();
  });

  router.get("/me", async (req, res) => {
    const user = requireAuth(req);
    res.json({ user: publicUser(user), sessions: await auth.listSessions(user.id) });
  });

  router.patch("/me", async (req, res) => {
    const user = requireAuth(req);
    const header = req.headers.authorization;
    const currentToken = header?.startsWith("Bearer ") ? header.slice(7) : (req.cookies?.[SESSION_COOKIE] as string | undefined);
    const body = parseOrThrow(updateProfileSchema, req.body);

    if (body.newPassword) {
      const { rows } = await db.query<{ password_hash: string | null }>(
        `SELECT password_hash FROM users WHERE id = $1`,
        [user.id],
      );
      const hash = rows[0]?.password_hash;
      if (hash) {
        const ok = body.currentPassword ? await verifyPassword(body.currentPassword, hash) : false;
        if (!ok) throw unauthorized("رمز عبور فعلی درست نیست");
      }
      const pwError = validatePasswordStrength(body.newPassword);
      if (pwError) throw badRequest(pwError);
      const newHash = await hashPassword(body.newPassword);
      await db.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [newHash, user.id]);
      await auth.revokeAllSessions(user.id);
      res.clearCookie(SESSION_COOKIE, { path: "/" });
    }

    if (body.name) {
      await db.query(`UPDATE users SET name = $1 WHERE id = $2`, [body.name, user.id]);
    }

    // اگر رمز تغییر کرده باشد همه‌ی نشست‌ها (از جمله نشست فعلی) باطل شده‌اند
    if (body.newPassword) {
      res.json({ user: null, requiresReauth: true });
      return;
    }
    const updated = await auth.resolveSession(req.ctx?.user ? currentToken : undefined);
    if (!updated) {
      res.json({ user: null, requiresReauth: true });
      return;
    }
    res.json({ user: publicUser(updated) });
  });

  return router;
}
