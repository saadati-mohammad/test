import { Router } from "express";
import type { DbClient } from "../db/index.js";
import type { AppConfig } from "../config.js";

export function createHealthRouter(db: DbClient, config: AppConfig): Router {
  const router = Router();
  const startedAt = Date.now();

  router.get("/", async (_req, res) => {
    let dbOk: boolean;
    try {
      await db.query("SELECT 1");
      dbOk = true;
    } catch {
      dbOk = false;
    }
    res.status(dbOk ? 200 : 503).json({
      status: dbOk ? "ok" : "degraded",
      version: "2.0.0",
      env: config.env,
      uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
      db: dbOk ? "up" : "down",
      demoMode: config.seedDemoUser,
      ephemeralStorage: config.ephemeralStorage,
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}
