import pg from "pg";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import type { AppConfig } from "../config.js";
import type { Logger } from "../logger.js";

/** سطح مشترک بین PGlite (تعبیه‌شده) و node-postgres (Postgres مدیریت‌شده) */
export interface DbClient {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
  /** اجرای چند دستور SQL (برای مایگریشن‌ها) */
  exec(text: string): Promise<void>;
  close(): Promise<void>;
}

function resolveMigrationsFolder(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(here, "../../migrations"), // dev: server/src/db → server/migrations
    resolve(here, "../../../../migrations"), // build: server/dist/server/src/db → server/migrations
    resolve(process.cwd(), "migrations"), // cwd = server
    resolve(process.cwd(), "server/migrations"), // cwd = repo root / Vercel function root (includeFiles)
    resolve(here, "../migrations"), // function bundle: migrations alongside the entry
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return candidates[0]!;
}

export async function openDatabase(config: AppConfig, logger: Logger): Promise<DbClient> {
  if (config.databaseUrl) {
    const pool = new pg.Pool({
      connectionString: config.databaseUrl,
      max: 10,
      idleTimeoutMillis: 30_000,
      ssl: config.databaseUrl.includes("localhost") ? undefined : { rejectUnauthorized: false },
    });
    await pool.query("SELECT 1");
    logger.info("connected to external PostgreSQL");
    return {
      query: async <T>(text: string, params?: unknown[]) => {
        const res = await pool.query(text, params as unknown[]);
        return { rows: res.rows as T[] };
      },
      exec: async (text: string) => {
        await pool.query(text);
      },
      close: () => pool.end(),
    };
  }

  const inMemory = config.pgliteDir === ":memory:" || config.pgliteDir === "";
  if (!inMemory) mkdirSync(config.pgliteDir, { recursive: true });
  // import پویا تا در حالت Postgres خارجی، PGlite (wasm) اصلاً بارگذاری نشود
  const { PGlite } = await import("@electric-sql/pglite");
  const client = inMemory ? new PGlite() : new PGlite(config.pgliteDir);
  await client.waitReady;
  logger.info({ dir: config.pgliteDir }, "opened embedded PGlite database");
  return {
    query: async <T>(text: string, params?: unknown[]) => {
      const res = await client.query<T>(text, params as unknown[]);
      return { rows: res.rows };
    },
    exec: async (text: string) => {
      await client.exec(text);
    },
    close: () => client.close(),
  };
}

/**
 * مایگریشن‌های SQL را به ترتیب شماره‌ی فایل اجرا می‌کند.
 * هر فایل یک‌بار اجرا می‌شود و در جدول schema_migrations ثبت می‌گردد (idempotent).
 */
export async function runMigrations(db: DbClient, logger: Logger): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id VARCHAR(255) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  const migrationsFolder = resolveMigrationsFolder();
  let files: string[];
  try {
    files = readdirSync(migrationsFolder)
      .filter((f) => f.endsWith(".sql"))
      .sort();
  } catch {
    logger.warn({ migrationsFolder }, "no migrations folder found");
    return;
  }

  const applied = new Set(
    (await db.query<{ id: string }>("SELECT id FROM schema_migrations")).rows.map((r) => r.id),
  );

  for (const file of files) {
    if (applied.has(file)) continue;
    const sqlText = readFileSync(resolve(migrationsFolder, file), "utf8");
    try {
      await db.exec(sqlText);
      await db.query("INSERT INTO schema_migrations (id) VALUES ($1)", [file]);
      logger.info({ migration: file }, "migration applied");
    } catch (err) {
      logger.error({ err, migration: file }, "migration failed");
      throw err;
    }
  }
}
