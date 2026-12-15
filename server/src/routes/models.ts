import { Router } from "express";
import { parseOrThrow, modelsRequestSchema } from "../http/validation.js";
import { requireAuth } from "../http/context.js";
import { PROVIDER_CATALOG, PROVIDER_ORDER, PLANS } from "../../../shared/catalog.js";
import type { AppConfig } from "../config.js";
import { isExternalProvider, loadRuntimeSettings } from "../services/runtime-settings.js";
import type { DbClient } from "../db/index.js";

interface ModelInfo {
  id: string;
  label?: string;
}

async function liveModels(provider: string, key: string): Promise<ModelInfo[]> {
  switch (provider) {
    case "anthropic": {
      const res = await fetch("https://api.anthropic.com/v1/models?limit=100", {
        headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { data?: Array<{ id: string; display_name?: string }> };
      return (json.data ?? []).map((m) => ({ id: m.id, label: m.display_name }));
    }
    case "openai": {
      const res = await fetch("https://api.openai.com/v1/models", {
        headers: { authorization: `Bearer ${key}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { data?: Array<{ id: string }> };
      return (json.data ?? [])
        .map((m) => ({ id: m.id }))
        .filter((m) => /^(gpt|o\d|chatgpt)/.test(m.id))
        .filter((m) => !/embed|tts|whisper|dall|audio|moderation|realtime|search|image/.test(m.id))
        .sort((a, b) => a.id.localeCompare(b.id));
    }
    case "openrouter": {
      const res = await fetch("https://openrouter.ai/api/v1/models", {
        headers: key ? { authorization: `Bearer ${key}` } : {},
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { data?: Array<{ id: string; name?: string }> };
      return (json.data ?? []).map((m) => ({ id: m.id, label: m.name }));
    }
    case "google": {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}&pageSize=200`,
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        models?: Array<{ name?: string; displayName?: string; supportedGenerationMethods?: string[] }>;
      };
      return (json.models ?? [])
        .filter((m) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
        .map((m) => ({ id: String(m.name ?? "").replace(/^models\//, ""), label: m.displayName }))
        .filter((m) => /gemini/.test(m.id));
    }
    default:
      return [];
  }
}

function keyForProvider(id: string, config: AppConfig): string {
  switch (id) {
    case "anthropic":
      return config.providerKeys.anthropic;
    case "openai":
      return config.providerKeys.openai;
    case "google":
      return config.providerKeys.google;
    case "openrouter":
      return config.providerKeys.openrouter;
    case "local":
      return config.localAiKey;
    default:
      return "";
  }
}

export function createModelsRouter(config: AppConfig, db?: DbClient): Router {
  const router = Router();

  /** فهرست سرویس‌دهنده‌ها + وضعیت پیکربندی سرور */
  router.get("/", async (req, res) => {
    requireAuth(req);
    const runtime = db ? await loadRuntimeSettings(db) : null;
    const providers = PROVIDER_ORDER.filter((id) => {
      if (!runtime?.generation.disableExternalProviders) return true;
      return !isExternalProvider(id);
    }).map((id) => {
      const p = PROVIDER_CATALOG[id];
      const configured =
        id === "demo" ? true : id === "local" ? Boolean(config.localAiUrl) : Boolean(keyForProvider(id, config));
      return {
        ...p,
        models: id === "local" && config.localAiModels.length > 0 ? config.localAiModels : p.models,
        serverConfigured: configured,
      };
    });
    res.json({
      providers,
      plans: PLANS,
      modelLabel: runtime?.model.label ?? "رایوانا",
      registrationOpen: runtime?.access.registrationOpen ?? true,
    });
  });

  /** لیست زنده‌ی مدل‌ها برای یک سرویس‌دهنده (با کلید سرور) */
  router.post("/", async (req, res) => {
    requireAuth(req);
    const body = parseOrThrow(modelsRequestSchema, req.body ?? {});
    const p = PROVIDER_CATALOG[body.provider];
    const key = keyForProvider(body.provider, config);
    if (body.provider === "local") {
      const models =
        config.localAiModels.length > 0 ? config.localAiModels : p.models;
      res.json({ models: models.map((id) => ({ id })), source: "catalog" });
      return;
    }
    if (!p.requiresKey || !key) {
      res.json({ models: p.models.map((id) => ({ id })), source: "catalog" });
      return;
    }
    try {
      const models = await liveModels(body.provider, key);
      res.json({ models: models.length ? models : p.models.map((id) => ({ id })), source: "live" });
    } catch (err) {
      res.json({
        models: p.models.map((id) => ({ id })),
        source: "catalog",
        warning: err instanceof Error ? err.message : "خطا در دریافت لیست مدل‌ها",
      });
    }
  });

  return router;
}
