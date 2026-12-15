import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

export type NodeEnv = "development" | "test" | "production";

export interface AppConfig {
  env: NodeEnv;
  isProd: boolean;
  port: number;
  /** مسیر فایل‌های استاتیک Angular (در پروداکشن) */
  webDist: string;
  /** مسیر دیتابیس PGlite (در صورت نبودن DATABASE_URL) */
  pgliteDir: string;
  /** آدرس اتصال PostgreSQL (اختیاری) */
  databaseUrl: string | null;
  jwtSecret: string;
  /** مدت اعتبار توکن ورود (ثانیه) */
  sessionTtlSec: number;
  /** کلیدهای سرویس‌دهنده‌های AI روی سرور (اختیاری) */
  providerKeys: {
    anthropic: string;
    openai: string;
    google: string;
    openrouter: string;
  };
  /** آدرس مدل محلی سازگار با OpenAI (Ollama/vLLM) — برای استقرار خودمیزبان */
  localAiUrl: string;
  /** کلید اختیاری مدل محلی */
  localAiKey: string;
  /** فهرست مدل‌های محلی (پیش‌فرض: rayvana-1) */
  localAiModels: string[];
  /** ساخت کاربر دمو/ادمین در استارتاپ */
  seedDemoUser: boolean;
  /** ذخیره‌سازی موقت (مثلاً /tmp روی Vercel بدون DATABASE_URL) */
  ephemeralStorage: boolean;
  corsOrigins: string[];
  logLevel: string;
  /** کوکی نشست secure باشد؟ (خودمیزبانی روی HTTP داخل شبکه → false) */
  cookieSecure: boolean;
}

function env(name: string, fallback = ""): string {
  return (process.env[name] ?? fallback).trim();
}

function ensureSecret(envName: string, devFallback: boolean): string {
  const fromEnv = env(envName);
  if (fromEnv) return fromEnv;
  if (!devFallback) {
    throw new Error(
      `${envName} must be set in production. Generate one with: openssl rand -base64 48`,
    );
  }
  // در محیط توسعه/تست: یک راز پایدار در فایل .data نگه می‌داریم تا بین ری‌استارت‌ها توکن‌ها نامعتبر نشوند
  const file = resolve(process.cwd(), ".data", "dev-jwt-secret");
  try {
    if (existsSync(file)) return readFileSync(file, "utf8").trim();
    const secret = randomBytes(48).toString("base64");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, secret, { mode: 0o600 });
    return secret;
  } catch {
    return randomBytes(48).toString("base64");
  }
}

export function loadConfig(): AppConfig {
  const nodeEnv = (env("NODE_ENV", "development") as NodeEnv) ?? "development";
  const isProd = nodeEnv === "production";
  const isTest = nodeEnv === "test";
  return {
    env: nodeEnv,
    isProd,
    port: Number(env("PORT", isProd ? "8080" : "4000")),
    webDist: resolve(process.cwd(), env("WEB_DIST", isProd ? "../web/dist/browser" : "../web/dist/browser")),
    // روی Vercel (بدون DATABASE_URL) فقط /tmp قابل نوشتن است
    pgliteDir: resolve(process.cwd(), env("PGLITE_DIR", process.env["VERCEL"] ? "/tmp/rayvana-pg" : ".data/pg")),
    databaseUrl: env("DATABASE_URL") || null,
    jwtSecret: ensureSecret("JWT_SECRET", !isProd),
    sessionTtlSec: Number(env("SESSION_TTL_HOURS", "24")) * 3600,
    providerKeys: {
      anthropic: env("ANTHROPIC_API_KEY"),
      openai: env("OPENAI_API_KEY"),
      google: env("GOOGLE_API_KEY") || env("GEMINI_API_KEY"),
      openrouter: env("OPENROUTER_API_KEY"),
    },
    localAiUrl: env("LOCAL_AI_URL"),
    localAiKey: env("LOCAL_AI_KEY"),
    localAiModels: env("LOCAL_AI_MODELS", "rayvana-1")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
    seedDemoUser: env("SEED_DEMO_USER", isProd ? "false" : "true") === "true",
    ephemeralStorage: !env("DATABASE_URL") && Boolean(process.env["VERCEL"]) && env("PGLITE_DIR", "/tmp/rayvana-pg").startsWith("/tmp"),
    corsOrigins: env("CORS_ORIGINS", "http://localhost:4200")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    logLevel: env("LOG_LEVEL", isTest ? "silent" : isProd ? "info" : "debug"),
    // پیش‌فرض: در پروداکشن secure؛ برای استقرار خودمیزبان روی HTTP مقدار COOKIE_SECURE=false بگذار
    cookieSecure: (() => {
      const raw = env("COOKIE_SECURE").toLowerCase();
      if (raw === "true" || raw === "1") return true;
      if (raw === "false" || raw === "0") return false;
      return isProd;
    })(),
  };
}
