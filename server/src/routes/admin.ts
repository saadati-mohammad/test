import { Router } from "express";
import { z } from "zod";
import type { DbClient } from "../db/index.js";
import { requireAdmin } from "../http/context.js";
import { notFound, badRequest } from "../http/errors.js";
import { parseOrThrow, adminUserUpdateSchema, idSchema } from "../http/validation.js";
import { writeAudit } from "../services/audit.js";

const listUsersSchema = z.object({
  q: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export function createAdminRouter(db: DbClient): Router {
  const router = Router();

  /** خلاصه‌ی KPI برای داشبورد مدیریت */
  router.get("/overview", async (req, res) => {
    requireAdmin(req);
    const [users, activeUsers, conversations, messages, usage, errors, byProvider] = await Promise.all([
      db.query<{ count: string }>(`SELECT COUNT(*) AS count FROM users`),
      db.query<{ count: string }>(
        `SELECT COUNT(DISTINCT user_id) AS count FROM sessions
          WHERE revoked_at IS NULL AND expires_at > now() AND last_used_at > now() - interval '7 days'`,
      ),
      db.query<{ count: string }>(`SELECT COUNT(*) AS count FROM conversations`),
      db.query<{ count: string }>(`SELECT COUNT(*) AS count FROM messages`),
      db.query<{ tokens: string | null; requests: string }>(
        `SELECT SUM(input_tokens + output_tokens) AS tokens, COUNT(*) AS requests
           FROM usage_events WHERE created_at >= date_trunc('month', now())`,
      ),
      db.query<{ count: string }>(
        `SELECT COUNT(*) AS count FROM usage_events
          WHERE error IS NOT NULL AND created_at >= now() - interval '24 hours'`,
      ),
      db.query<{ provider: string; tokens: string; requests: string }>(
        `SELECT provider, SUM(input_tokens + output_tokens) AS tokens, COUNT(*) AS requests
           FROM usage_events WHERE created_at >= date_trunc('month', now())
          GROUP BY provider ORDER BY tokens DESC`,
      ),
    ]);

    const daily = await db.query<{ day: string; tokens: string; requests: string }>(
      `SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day,
              SUM(input_tokens + output_tokens) AS tokens, COUNT(*) AS requests
         FROM usage_events
        WHERE created_at >= now() - interval '14 days'
        GROUP BY 1 ORDER BY 1 ASC`,
    );

    res.json({
      users: Number(users.rows[0]?.count ?? 0),
      activeUsers7d: Number(activeUsers.rows[0]?.count ?? 0),
      conversations: Number(conversations.rows[0]?.count ?? 0),
      messages: Number(messages.rows[0]?.count ?? 0),
      tokensThisMonth: Number(usage.rows[0]?.tokens ?? 0),
      requestsThisMonth: Number(usage.rows[0]?.requests ?? 0),
      errors24h: Number(errors.rows[0]?.count ?? 0),
      byProvider: byProvider.rows.map((r) => ({
        provider: r.provider,
        tokens: Number(r.tokens),
        requests: Number(r.requests),
      })),
      daily: daily.rows.map((r) => ({
        day: r.day,
        tokens: Number(r.tokens),
        requests: Number(r.requests),
      })),
    });
  });

  /** فهرست کاربران */
  router.get("/users", async (req, res) => {
    requireAdmin(req);
    const q = parseOrThrow(listUsersSchema, req.query);
    const params: unknown[] = [];
    let where = "";
    if (q.q) {
      params.push(`%${q.q}%`);
      where = `WHERE u.email ILIKE $1 OR u.name ILIKE $1`;
    }
    params.push(q.limit, q.offset);
    const { rows } = await db.query<{
      id: string;
      email: string;
      name: string;
      role: string;
      status: string;
      plan: string;
      created_at: Date;
      last_login_at: Date | null;
      workspace_id: string | null;
      workspace_name: string | null;
      tokens_used: string | null;
      monthly_token_quota: string | null;
    }>(
      `SELECT u.id, u.email, u.name, u.role, u.status, u.plan, u.created_at, u.last_login_at,
              w.id AS workspace_id, w.name AS workspace_name,
              w.tokens_used_this_period AS tokens_used, w.monthly_token_quota
         FROM users u
         LEFT JOIN LATERAL (
           SELECT ws.* FROM workspace_members wm JOIN workspaces ws ON ws.id = wm.workspace_id
            WHERE wm.user_id = u.id ORDER BY (wm.role = 'owner') DESC LIMIT 1
         ) w ON true
         ${where}
        ORDER BY u.created_at DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    res.json({
      items: rows.map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role,
        status: u.status,
        plan: u.plan,
        createdAt: new Date(u.created_at).toISOString(),
        lastLoginAt: u.last_login_at ? new Date(u.last_login_at).toISOString() : null,
        workspace: u.workspace_id
          ? {
              id: u.workspace_id,
              name: u.workspace_name,
              tokensUsed: Number(u.tokens_used ?? 0),
              monthlyTokenQuota: Number(u.monthly_token_quota ?? 0),
            }
          : null,
      })),
    });
  });

  /** تغییر نقش/وضعیت/پلن/سهمیه‌ی کاربر */
  router.patch("/users/:id", async (req, res) => {
    const admin = requireAdmin(req);
    const id = parseOrThrow(idSchema, req.params["id"]);
    const body = parseOrThrow(adminUserUpdateSchema, req.body ?? {});

    const found = await db.query<{ id: string; email: string }>(`SELECT id, email FROM users WHERE id = $1`, [id]);
    if (found.rows.length === 0) throw notFound("کاربر پیدا نشد");
    if (id === admin.id && (body.role === "member" || body.status === "disabled")) {
      throw badRequest("نمی‌توانی نقش مدیر یا وضعیت خودت را تغییر دهی");
    }

    const sets: string[] = [];
    const params: unknown[] = [id];
    const add = (col: string, val: unknown) => {
      params.push(val);
      sets.push(`${col} = $${params.length}`);
    };
    if (body.role !== undefined) add("role", body.role);
    if (body.status !== undefined) add("status", body.status);
    if (body.plan !== undefined) add("plan", body.plan);
    if (body.monthlyTokenQuota !== undefined) add("monthly_token_quota", body.monthlyTokenQuota);
    if (sets.length === 0) throw badRequest("هیچ تغییری ارسال نشده است");

    await db.query(`UPDATE users SET ${sets.join(", ")} WHERE id = $1`, params);

    // همگام‌سازی سهمیه/پلن با فضای کاری شخصی کاربر
    if (body.plan !== undefined || body.monthlyTokenQuota !== undefined) {
      const ws = await db.query<{ workspace_id: string }>(
        `SELECT workspace_id FROM workspace_members WHERE user_id = $1 AND role = 'owner' LIMIT 1`,
        [id],
      );
      const wsId = ws.rows[0]?.workspace_id;
      if (wsId) {
        const wsSets: string[] = [];
        const wsParams: unknown[] = [wsId];
        if (body.plan !== undefined) {
          wsParams.push(body.plan);
          wsSets.push(`plan = $${wsParams.length}`);
        }
        if (body.monthlyTokenQuota !== undefined) {
          wsParams.push(body.monthlyTokenQuota);
          wsSets.push(`monthly_token_quota = $${wsParams.length}`);
        }
        await db.query(`UPDATE workspaces SET ${wsSets.join(", ")} WHERE id = $1`, wsParams);
      }
    }

    await writeAudit(db, {
      actorUserId: admin.id,
      action: "admin.user_update",
      target: id,
      meta: body as Record<string, unknown>,
    });
    res.json({ ok: true });
  });

  /** رخدادهای حسابرسی */
  router.get("/audit", async (req, res) => {
    requireAdmin(req);
    const limit = Math.min(200, Math.max(1, Number(req.query["limit"] ?? 50)));
    const { rows } = await db.query<{
      id: string;
      actor_user_id: string | null;
      action: string;
      target: string | null;
      ip: string | null;
      meta: Record<string, unknown>;
      created_at: Date;
      actor_email: string | null;
    }>(
      `SELECT a.id, a.actor_user_id, a.action, a.target, a.ip, a.meta, a.created_at, u.email AS actor_email
         FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id
        ORDER BY a.created_at DESC LIMIT $1`,
      [limit],
    );
    res.json({
      items: rows.map((r) => ({
        id: String(r.id),
        actorEmail: r.actor_email,
        action: r.action,
        target: r.target,
        ip: r.ip,
        meta: r.meta,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    });
  });

  return router;
}
