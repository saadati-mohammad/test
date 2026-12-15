import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Express } from "express";
import request from "supertest";
import type { AppConfig } from "../src/config.js";
import { openDatabase, runMigrations, type DbClient } from "../src/db/index.js";
import { seedDevData } from "../src/db/seed.js";
import { createApp } from "../src/app.js";
import { createLogger } from "../src/logger.js";

export interface TestContext {
  app: Express;
  db: DbClient;
  config: AppConfig;
  dir: string;
  close: () => Promise<void>;
}

/** یک اپ کامل با دیتابیس PGlite موقت می‌سازد. */
export async function createTestContext(): Promise<TestContext> {
  const dir = mkdtempSync(join(tmpdir(), "rayvana-test-"));
  const config: AppConfig = {
    env: "test",
    isProd: false,
    port: 0,
    webDist: join(dir, "no-web-dist"),
    pgliteDir: join(dir, "pg"),
    databaseUrl: null,
    jwtSecret: "test-secret-test-secret-test-secret-test-secret",
    sessionTtlSec: 3600,
    providerKeys: { anthropic: "", openai: "", google: "", openrouter: "" },
    localAiUrl: "",
    localAiKey: "",
    localAiModels: ["rayvana-1"],
    seedDemoUser: true,
    corsOrigins: ["http://localhost:4200"],
    logLevel: "silent",
    cookieSecure: false,
  };
  const logger = createLogger(config);
  const db = await openDatabase(config, logger);
  await runMigrations(db, logger);
  await seedDevData(db, config, logger);
  const app = createApp({ db, config, logger });
  return {
    app,
    db,
    config,
    dir,
    close: async () => {
      await db.close().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export const DEMO_PASSWORD = "rayvana-demo-1234";
export const ADMIN_EMAIL = "admin@rayvana.local";
export const USER_EMAIL = "demo@rayvana.local";

export interface Session {
  /** مقدار خام JWT نشست */
  token: string;
  /** هدر Cookie آماده برای supertest */
  cookie: string;
  user: Record<string, unknown>;
}

function cookieFrom(setCookie: unknown, name: string): string {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [String(setCookie)] : [];
  for (const item of list) {
    const first = String(item).split(";")[0] ?? "";
    const idx = first.indexOf("=");
    if (idx > 0 && first.slice(0, idx) === name) return first.slice(idx + 1);
  }
  return "";
}

export function sessionFromLogin(res: request.Response): Session {
  const token = cookieFrom(res.headers["set-cookie"], "rayvana_session");
  return { token, cookie: `rayvana_session=${token}`, user: (res.body.user ?? {}) as Record<string, unknown> };
}

/** ورود با ایمیل/رمز و برگرداندن نشست (کوکی + JWT) */
export async function login(app: Express, email: string, password = DEMO_PASSWORD): Promise<Session> {
  const res = await request(app).post("/api/auth/login").send({ email, password });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return sessionFromLogin(res);
}

export function bearer(session: Session): string {
  return `Bearer ${session.token}`;
}
