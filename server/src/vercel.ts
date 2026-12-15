import type { IncomingMessage, ServerResponse } from "node:http";
import { loadConfig } from "./config.js";
import { createLogger } from "./logger.js";
import { openDatabase, runMigrations, type DbClient } from "./db/index.js";
import { seedDevData } from "./db/seed.js";
import { createApp } from "./app.js";
import type { Express } from "express";

/**
 * ورودی Vercel Functions — همان اپ Express را به‌صورت یک فانکشن سرو می‌کند.
 * اتصال دیتابیس و مایگریشن یک‌بار در طول عمر نمونه (cold start) انجام و کش می‌شود.
 */
type Handler = (req: IncomingMessage, res: ServerResponse) => void;

let ready: Promise<{ app: Express; db: DbClient }> | null = null;

function init(): Promise<{ app: Express; db: DbClient }> {
  if (!ready) {
    ready = (async () => {
      const config = loadConfig();
      const logger = createLogger(config);
      const db = await openDatabase(config, logger);
      await runMigrations(db, logger);
      await seedDevData(db, config, logger);
      // در Vercel پوشه‌ی web/dist وجود ندارد؛ استاتیک‌ها از CDN سرو می‌شوند.
      const app = createApp({ db, config, logger });
      return { app, db };
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { app } = await init();
  return (app as unknown as Handler)(req, res);
}
