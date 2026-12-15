import type { DbClient } from "../db/index.js";

export async function writeAudit(
  db: DbClient,
  entry: {
    actorUserId?: string | null;
    action: string;
    target?: string | null;
    ip?: string | null;
    meta?: Record<string, unknown>;
  },
): Promise<void> {
  try {
    await db.query(
      `INSERT INTO audit_logs (actor_user_id, action, target, ip, meta)
       VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [
        entry.actorUserId ?? null,
        entry.action,
        entry.target ?? null,
        entry.ip ?? null,
        JSON.stringify(entry.meta ?? {}),
      ],
    );
  } catch {
    // ثبت لاگ نباید مسیر اصلی را بشکند
  }
}
