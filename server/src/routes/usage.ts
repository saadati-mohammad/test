import { Router } from "express";
import type { DbClient } from "../db/index.js";
import { requireAuth } from "../http/context.js";
import { getUsageSummary } from "../services/usage.js";

export function createUsageRouter(db: DbClient): Router {
  const router = Router();
  router.get("/", async (req, res) => {
    const user = requireAuth(req);
    const summary = await getUsageSummary(db, user.id, user.workspaceId);
    res.json(summary);
  });
  return router;
}
