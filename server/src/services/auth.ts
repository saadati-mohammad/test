import { createHash, randomUUID } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import type { AppConfig } from "../config.js";
import type { DbClient } from "../db/index.js";

export interface SessionUser {
  id: string;
  /** شناسه‌ی نشست فعلی (برای کارهایی مثل تغییر فضای کاری فعال) */
  sessionId: string;
  email: string;
  name: string;
  role: "admin" | "member";
  status: "active" | "disabled";
  plan: string;
  workspaceId: string;
  workspaceRole: "owner" | "admin" | "member";
  workspaceName: string;
  monthlyTokenQuota: number;
  tokensUsed: number;
}

export const SESSION_COOKIE = "rayanai_session";

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

export class AuthService {
  private readonly secret: Uint8Array;

  constructor(
    private readonly db: DbClient,
    private readonly config: AppConfig,
  ) {
    this.secret = new TextEncoder().encode(config.jwtSecret);
  }

  /** نشست جدید می‌سازد و توکن JWT امضاشده برمی‌گرداند */
  async createSession(
    userId: string,
    meta: { userAgent?: string; ip?: string },
  ): Promise<{ token: string; expiresAt: Date }> {
    const sid = randomUUID();
    const expiresAt = new Date(Date.now() + this.config.sessionTtlSec * 1000);
    const token = await new SignJWT({ sid })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuedAt()
      .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
      .sign(this.secret);

    await this.db.query(
      `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [sid, userId, sha256(token), meta.userAgent?.slice(0, 400) ?? null, meta.ip ?? null, expiresAt],
    );
    await this.db.query(`UPDATE users SET last_login_at = now() WHERE id = $1`, [userId]);

    return { token, expiresAt };
  }

  /** توکن را اعتبارسنجی می‌کند و کاربر + فضای کاری فعالش را برمی‌گرداند */
  async resolveSession(token: string | undefined): Promise<SessionUser | null> {
    if (!token) return null;
    let sid: string | undefined;
    let sub: string | undefined;
    try {
      const { payload } = await jwtVerify(token, this.secret, { algorithms: ["HS256"] });
      sid = typeof payload["sid"] === "string" ? payload["sid"] : undefined;
      sub = typeof payload.sub === "string" ? payload.sub : undefined;
    } catch {
      return null;
    }
    if (!sid || !sub) return null;

    const { rows } = await this.db.query<{
      session_id: string;
      user_id: string;
      email: string;
      name: string;
      role: SessionUser["role"];
      status: SessionUser["status"];
      plan: string;
      workspace_id: string;
      workspace_role: SessionUser["workspaceRole"];
      workspace_name: string;
      monthly_token_quota: string;
      tokens_used_this_period: string;
    }>(
      `SELECT s.id AS session_id, u.id AS user_id, u.email, u.name, u.role, u.status, u.plan,
              w.id AS workspace_id, wm.role AS workspace_role, w.name AS workspace_name,
              w.monthly_token_quota, w.tokens_used_this_period
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         JOIN LATERAL (
           SELECT ws.id, ws.name, ws.monthly_token_quota, ws.tokens_used_this_period, wm.role
             FROM workspace_members wm
             JOIN workspaces ws ON ws.id = wm.workspace_id
            WHERE wm.user_id = u.id
            ORDER BY (ws.id = s.active_workspace_id) DESC, (wm.role = 'owner') DESC, ws.created_at ASC
            LIMIT 1
         ) w ON true
         JOIN workspace_members wm ON wm.workspace_id = w.id AND wm.user_id = u.id
        WHERE s.id = $1 AND s.user_id = $2 AND s.revoked_at IS NULL AND s.expires_at > now()`,
      [sid, sub],
    );

    const row = rows[0];
    if (!row || row.status !== "active") return null;

    // به‌روزرسانی last_used_at به‌صورت غیرمسدودکننده (خطا نادیده گرفته می‌شود)
    void this.db
      .query(`UPDATE sessions SET last_used_at = now() WHERE id = $1`, [sid])
      .catch(() => undefined);

    return {
      id: row.user_id,
      sessionId: row.session_id,
      email: row.email,
      name: row.name,
      role: row.role,
      status: row.status,
      plan: row.plan,
      workspaceId: row.workspace_id,
      workspaceRole: row.workspace_role,
      workspaceName: row.workspace_name,
      monthlyTokenQuota: Number(row.monthly_token_quota),
      tokensUsed: Number(row.tokens_used_this_period),
    };
  }

  async revokeSession(token: string): Promise<void> {
    await this.db.query(`UPDATE sessions SET revoked_at = now() WHERE token_hash = $1`, [sha256(token)]);
  }

  async revokeAllSessions(userId: string): Promise<void> {
    await this.db.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [
      userId,
    ]);
  }

  async listSessions(userId: string) {
    const { rows } = await this.db.query<{
      id: string;
      user_agent: string | null;
      ip: string | null;
      last_used_at: Date;
      created_at: Date;
    }>(
      `SELECT id, user_agent, ip, last_used_at, created_at
         FROM sessions WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
        ORDER BY last_used_at DESC`,
      [userId],
    );
    return rows;
  }
}
