import { Router } from "express";
import type { DbClient } from "../db/index.js";
import type { Logger } from "../logger.js";
import { parseOrThrow, publicLeadSchema } from "../http/validation.js";
import { writeAudit } from "../services/audit.js";
import { PLANS, PROVIDER_ORDER, PROVIDER_CATALOG } from "../../../shared/catalog.js";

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
  router.get("/capabilities", (_req, res) => {
    const providers = PROVIDER_ORDER.map((id) => {
      const p = PROVIDER_CATALOG[id];
      return {
        id: p.id,
        name: p.name,
        nameFa: p.nameFa,
        description: p.description,
        models: p.models,
        supportsVision: p.supportsVision,
      };
    });
    res.json({ providers });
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
