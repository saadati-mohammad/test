import { Router } from "express";
import type { DbClient } from "../db/index.js";
import type { Logger } from "../logger.js";
import { parseOrThrow, publicLeadSchema } from "../http/validation.js";
import { writeAudit } from "../services/audit.js";
import { PLANS, PROVIDER_ORDER, PROVIDER_CATALOG } from "../../../shared/catalog.js";
import { loadRuntimeSettings } from "../services/runtime-settings.js";

/**
 * مسیرهای عمومی صفحه‌ی لندینگ (بدون نیاز به ورود).
 * فقط داده‌های غیرحساس برمی‌گردانند: پلن‌ها، فهرست سرویس‌دهنده‌ها و دریافت سرنخ فروش.
 */
export function createPublicRouter(db: DbClient, logger: Logger): Router {
  const router = Router();

  /** پلن‌های قیمت‌گذاری برای صفحه‌ی لندینگ */
  router.get("/plans", (_req, res) => {
    res.json({ plans: PLANS });
  });

  /** قابلیت‌ها و مدل‌های پشتیبانی‌شده (بدون افشای وضعیت کلیدهای سرور) */
  router.get("/capabilities", async (_req, res) => {
    const runtime = await loadRuntimeSettings(db);
    const providers = PROVIDER_ORDER.filter((id) => {
      if (id === "local") return true;
      if (runtime.generation.disableExternalProviders && id !== "demo") return false;
      return true;
    }).map((id) => {
      const p = PROVIDER_CATALOG[id];
      let models = p.models;
      if (id === "local" && runtime.model.provider === "local" && runtime.model.model) {
        models = Array.from(new Set([runtime.model.model, ...p.models]));
      }
      return {
        id: p.id,
        name: p.name,
        nameFa: p.nameFa,
        description: p.description,
        models,
        supportsVision: p.supportsVision,
      };
    });
    res.json({ providers });
  });

  /** تنظیمات ظاهری/عمومی سایت برای UI (بدون داده‌ی حساس) */
  router.get("/ui", async (_req, res) => {
    const runtime = await loadRuntimeSettings(db);
    res.json({
      announcement: runtime.announcement,
      maintenance: { enabled: runtime.access.maintenance.enabled },
      registrationOpen: runtime.access.registrationOpen,
      modelLabel: runtime.model.label,
    });
  });

  /** دریافت سرنخ فروش سازمانی از فرم لندینگ */
  router.post("/contact-sales", async (req, res) => {
    const body = parseOrThrow(publicLeadSchema, req.body ?? {});
    await writeAudit(db, {
      action: "sales.lead.public",
      meta: {
        name: body.name,
        email: body.email,
        company: body.company,
        phone: body.phone,
        message: body.message,
      },
    });
    logger.info({ company: body.company }, "public sales lead received");
    res.status(201).json({ ok: true, message: "درخواستت ثبت شد؛ تیم فروش به‌زودی تماس می‌گیرد." });
  });

  return router;
}
