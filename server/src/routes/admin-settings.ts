import { Router } from "express";
import type { DbClient } from "../db/index.js";
import { requireAdmin } from "../http/context.js";
import { badRequest } from "../http/errors.js";
import { parseOrThrow } from "../http/validation.js";
import { runtimeSettingsPatchSchema } from "../http/validation-settings.js";
import { validateRule } from "../services/content-filter.js";
import {
  loadRuntimeSettingsRecord,
  resetRuntimeSettings,
  saveRuntimeSettings,
  withDefaults,
  DEFAULT_RUNTIME_SETTINGS,
  type RuntimeSettings,
} from "../services/runtime-settings.js";
import { writeAudit } from "../services/audit.js";
import { PROVIDER_CATALOG } from "../../../shared/catalog.js";

/**
 * مسیرهای مدیریتی «کنترل رایوانا»: خواندن/تغییر تنظیمات زمان‌اجرا.
 * فقط مدیر سیستم دسترسی دارد و هر تغییر در لاگ حسابرسی ثبت می‌شود.
 */
export function createAdminSettingsRouter(db: DbClient): Router {
  const router = Router();

  /** خواندن تنظیمات فعلی + مقادیر پیش‌فرض */
  router.get("/", async (req, res) => {
    requireAdmin(req);
    const record = await loadRuntimeSettingsRecord(db);
    res.json({
      settings: record.settings,
      defaults: DEFAULT_RUNTIME_SETTINGS,
      updatedAt: record.updatedAt,
      updatedByEmail: record.updatedByEmail,
    });
  });

  /** به‌روزرسانی جزئی تنظیمات (deep merge) با اعتبارسنجی */
  router.patch("/", async (req, res) => {
    const admin = requireAdmin(req);
    const patch = parseOrThrow(runtimeSettingsPatchSchema, req.body ?? {});

    // اعتبارسنجی قواعد regex پیش از ذخیره
    const filterScopes = [
      { key: "input", scope: patch.filters?.input },
      { key: "output", scope: patch.filters?.output },
    ];
    for (const { key, scope } of filterScopes) {
      for (const rule of scope?.rules ?? []) {
        const err = validateRule({ ...rule, replacement: rule.replacement, flags: rule.flags });
        if (err) throw badRequest(`${rule.label || rule.id}: ${err}`);
        if (key === "output" && rule.action === "block") {
          throw badRequest("در فیلتر خروجی فقط «جایگزینی» مجاز است؛ برای مسدودسازی از فیلتر ورودی استفاده کن.");
        }
      }
    }

    // سرویس‌دهنده‌ی مدل پیشنهادی باید معتبر باشد
    if (patch.model?.provider && !PROVIDER_CATALOG[patch.model.provider]) {
      throw badRequest("سرویس‌دهنده نامعتبر است");
    }

    const settings = await saveRuntimeSettings(db, patch, admin.id);
    await writeAudit(db, {
      actorUserId: admin.id,
      action: "admin.settings_update",
      target: "runtime_settings",
      meta: summarize(settings),
    });
    res.json({ settings, saved: true });
  });

  /** بازگردانی به تنظیمات پیش‌فرض */
  router.post("/reset", async (req, res) => {
    const admin = requireAdmin(req);
    const settings = await resetRuntimeSettings(db, admin.id);
    await writeAudit(db, {
      actorUserId: admin.id,
      action: "admin.settings_reset",
      target: "runtime_settings",
    });
    res.json({ settings, saved: true });
  });

  return router;
}

/** خلاصه‌ی امن برای لاگ حسابرسی (بدون پرامپت کامل) */
function summarize(settings: RuntimeSettings): Record<string, unknown> {
  return {
    promptLength: settings.prompts.systemPrompt.length,
    filtersInputEnabled: settings.filters.input.enabled,
    filtersOutputEnabled: settings.filters.output.enabled,
    blockedWordsInput: settings.filters.input.blockedWords.length,
    blockedWordsOutput: settings.filters.output.blockedWords.length,
    rulesInput: settings.filters.input.rules.length,
    rulesOutput: settings.filters.output.rules.length,
    disableExternalProviders: settings.generation.disableExternalProviders,
    registrationOpen: settings.access.registrationOpen,
    maintenance: settings.access.maintenance.enabled,
    defaultModel: `${settings.model.provider}/${settings.model.model}`,
  };
}

/** اعتبارسنجی سبک برای تنظیمات ذخیره‌شده (در تست‌ها استفاده می‌شود) */
export function normalizeSettingsForTest(stored: unknown): RuntimeSettings {
  return withDefaults(stored);
}
