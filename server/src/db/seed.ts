import { randomUUID } from "node:crypto";
import type { DbClient } from "./index.js";
import type { AppConfig } from "../config.js";
import type { Logger } from "../logger.js";
import { hashPassword } from "../http/password.js";

/** کاربران دمو برای محیط توسعه: ادمین و کاربر عادی (رمز: rayanai-demo-1234) */
export async function seedDevData(db: DbClient, config: AppConfig, logger: Logger): Promise<void> {
  if (!config.seedDemoUser) return;

  const demoPass = process.env["SEED_DEMO_PASSWORD"] || "rayanai-demo-1234";
  const accounts = [
    { email: "admin@rayanai.local", name: "مدیر رایان‌ای‌آی", role: "admin" as const, plan: "enterprise" as const, quota: 100_000_000 },
    { email: "demo@rayanai.local", name: "کاربر نمونه", role: "member" as const, plan: "pro" as const, quota: 2_500_000 },
  ];

  for (const acc of accounts) {
    const existing = await db.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [acc.email]);
    if (existing.rows.length > 0) continue;

    const userId = randomUUID();
    const workspaceId = randomUUID();
    const hash = await hashPassword(demoPass);
    await db.query("BEGIN");
    try {
      await db.query(
        `INSERT INTO users (id, email, name, password_hash, role, plan, monthly_token_quota)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [userId, acc.email, acc.name, hash, acc.role, acc.plan, acc.quota],
      );
      await db.query(
        `INSERT INTO workspaces (id, name, slug, plan, monthly_token_quota, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [workspaceId, `فضای کاری ${acc.name}`, `ws-${userId.slice(0, 8)}`, acc.plan, acc.quota, userId],
      );
      await db.query(
        `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')`,
        [workspaceId, userId],
      );
      await db.query("COMMIT");
      logger.info({ email: acc.email, role: acc.role }, "seeded demo user");
    } catch (err) {
      await db.query("ROLLBACK");
      throw err;
    }
  }
}
