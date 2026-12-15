import { Router } from "express";
import { randomUUID } from "node:crypto";
import type { DbClient } from "../db/index.js";
import type { Logger } from "../logger.js";
import { requireAuth, requireWorkspaceRole } from "../http/context.js";
import { badRequest, conflict, forbidden, notFound } from "../http/errors.js";
import { parseOrThrow, inviteMemberSchema, workspaceUpdateSchema, contactSalesSchema, planSchema, idSchema } from "../http/validation.js";
import { writeAudit } from "../services/audit.js";
import { planById } from "../../../shared/catalog.js";

export function createWorkspaceRouter(db: DbClient, logger: Logger): Router {
  const router = Router();

  /** اطلاعات فضای کاری فعلی + اعضا + برنامه */
  router.get("/", async (req, res) => {
    const user = requireAuth(req);
    const ws = await db.query<{
      id: string;
      name: string;
      slug: string;
      plan: string;
      monthly_token_quota: string;
      tokens_used_this_period: string;
      quota_period_start: Date;
      created_at: Date;
    }>(`SELECT * FROM workspaces WHERE id = $1`, [user.workspaceId]);
    const row = ws.rows[0];
    if (!row) throw notFound("فضای کاری پیدا نشد");

    const members = await db.query<{
      user_id: string;
      email: string;
      name: string;
      role: string;
      created_at: Date;
    }>(
      `SELECT wm.user_id, u.email, u.name, wm.role, wm.created_at
         FROM workspace_members wm JOIN users u ON u.id = wm.user_id
        WHERE wm.workspace_id = $1 ORDER BY wm.created_at ASC`,
      [user.workspaceId],
    );

    const plan = planById(row.plan);
    res.json({
      workspace: {
        id: row.id,
        name: row.name,
        slug: row.slug,
        plan: row.plan,
        planName: plan.nameFa,
        tokensUsed: Number(row.tokens_used_this_period),
        monthlyTokenQuota: Number(row.monthly_token_quota),
        periodStart: new Date(row.quota_period_start).toISOString(),
        createdAt: new Date(row.created_at).toISOString(),
      },
      members: members.rows.map((m) => ({
        userId: m.user_id,
        email: m.email,
        name: m.name,
        role: m.role,
        joinedAt: new Date(m.created_at).toISOString(),
      })),
      plan,
      myRole: user.workspaceRole,
    });
  });

  /** فهرست فضاهای کاری که کاربر عضو آن‌هاست */
  router.get("/list", async (req, res) => {
    const user = requireAuth(req);
    const { rows } = await db.query<{
      id: string;
      name: string;
      slug: string;
      plan: string;
      role: string;
      tokens_used_this_period: string;
      monthly_token_quota: string;
      member_count: string;
    }>(
      `SELECT w.id, w.name, w.slug, w.plan, wm.role, w.tokens_used_this_period, w.monthly_token_quota,
              (SELECT COUNT(*) FROM workspace_members x WHERE x.workspace_id = w.id) AS member_count
         FROM workspace_members wm JOIN workspaces w ON w.id = wm.workspace_id
        WHERE wm.user_id = $1
        ORDER BY (wm.role = 'owner') DESC, w.created_at ASC`,
      [user.id],
    );
    res.json({
      activeWorkspaceId: user.workspaceId,
      items: rows.map((r) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        plan: r.plan,
        planName: planById(r.plan).nameFa,
        role: r.role,
        tokensUsed: Number(r.tokens_used_this_period),
        monthlyTokenQuota: Number(r.monthly_token_quota),
        memberCount: Number(r.member_count),
      })),
    });
  });

  /** تغییر فضای کاری فعال این نشست */
  router.post("/switch", async (req, res) => {
    const user = requireAuth(req);
    const workspaceId = parseOrThrow(idSchema, (req.body as { workspaceId?: string } | undefined)?.workspaceId);
    const member = await db.query<{ role: string }>(
      `SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`,
      [workspaceId, user.id],
    );
    if (member.rows.length === 0) throw forbidden("عضو این فضای کاری نیستی");
    await db.query(`UPDATE sessions SET active_workspace_id = $1 WHERE id = $2`, [workspaceId, user.sessionId]);
    res.json({ ok: true, workspaceId });
  });

  /** تغییر نام فضای کاری (فقط owner/admin) */
  router.patch("/", async (req, res) => {
    const user = requireWorkspaceRole(req, ["owner", "admin"]);
    const body = parseOrThrow(workspaceUpdateSchema, req.body ?? {});
    if (!body.name) throw badRequest("نام جدید را وارد کن");
    await db.query(`UPDATE workspaces SET name = $1 WHERE id = $2`, [body.name, user.workspaceId]);
    await writeAudit(db, {
      actorUserId: user.id,
      action: "workspace.rename",
      target: user.workspaceId,
      meta: { name: body.name },
    });
    res.json({ ok: true });
  });

  /** افزودن عضو: کاربر باید از قبل در رایان‌ای‌آی ثبت‌نام کرده باشد */
  router.post("/members", async (req, res) => {
    const user = requireWorkspaceRole(req, ["owner", "admin"]);
    const body = parseOrThrow(inviteMemberSchema, req.body ?? {});
    if (body.role === "admin" && user.workspaceRole !== "owner") {
      throw forbidden("فقط مالک فضای کاری می‌تواند مدیر اضافه کند");
    }

    const found = await db.query<{ id: string; name: string }>(
      `SELECT id, name FROM users WHERE email = $1 AND status = 'active'`,
      [body.email],
    );
    const target = found.rows[0];
    if (!target) throw notFound("کاربری با این ایمیل در رایان‌ای‌آی ثبت‌نام نکرده است");

    const existing = await db.query(
      `SELECT 1 FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`,
      [user.workspaceId, target.id],
    );
    if (existing.rows.length > 0) throw conflict("این کاربر از قبل عضو فضای کاری است");

    await db.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, $3)`,
      [user.workspaceId, target.id, body.role],
    );
    await writeAudit(db, {
      actorUserId: user.id,
      action: "workspace.member_add",
      target: target.id,
      meta: { email: body.email, role: body.role },
    });
    res.status(201).json({ ok: true });
  });

  /** حذف عضو (غیر از مالک) */
  router.delete("/members/:userId", async (req, res) => {
    const user = requireWorkspaceRole(req, ["owner", "admin"]);
    const targetId = String(req.params["userId"]);
    if (targetId === user.id) throw badRequest("نمی‌توانی خودت را از فضای کاری حذف کنی");
    const target = await db.query<{ role: string }>(
      `SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`,
      [user.workspaceId, targetId],
    );
    if (target.rows[0]?.role === "owner") throw forbidden("مالک فضای کاری قابل حذف نیست");
    await db.query(`DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`, [
      user.workspaceId,
      targetId,
    ]);
    await writeAudit(db, { actorUserId: user.id, action: "workspace.member_remove", target: targetId });
    res.status(204).end();
  });

  /** ارتقای پلن (در نسخه‌ی تجاری به درگاه پرداخت وصل می‌شود؛ فعلاً شبیه‌سازی) */
  router.post("/plan", async (req, res) => {
    const user = requireWorkspaceRole(req, ["owner"]);
    const planId = parseOrThrow(planSchema, (req.body as { plan?: string } | undefined)?.plan);
    const plan = planById(planId);
    if (planId === "enterprise") throw badRequest("برای پلن سازمانی با فروش تماس بگیرید");

    await db.query(`UPDATE workspaces SET plan = $1, monthly_token_quota = $2 WHERE id = $3`, [
      plan.id,
      plan.tokenQuota,
      user.workspaceId,
    ]);
    await writeAudit(db, { actorUserId: user.id, action: "workspace.plan_change", meta: { plan: planId } });
    logger.info({ workspaceId: user.workspaceId, plan: planId }, "workspace plan changed");
    res.json({ ok: true, plan });
  });

  /** رهگیری درگاه/درخواست فروش سازمانی */
  router.post("/contact-sales", async (req, res) => {
    const user = requireAuth(req);
    const body = parseOrThrow(contactSalesSchema, req.body ?? {});
    await writeAudit(db, {
      actorUserId: user.id,
      action: "sales.lead",
      meta: { company: body.company, phone: body.phone, message: body.message, email: user.email },
    });
    res.status(201).json({ ok: true, message: "درخواستت ثبت شد؛ تیم فروش به‌زودی تماس می‌گیرد." });
  });

  return router;
}

export function makeInviteToken(): string {
  return randomUUID();
}
