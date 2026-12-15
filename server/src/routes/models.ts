import { Router } from "express";
import { parseOrThrow, modelsRequestSchema } from "../http/validation.js";
import { requireAuth } from "../http/context.js";
import { PROVIDER_CATALOG, PROVIDER_ORDER, PLANS } from "../../../shared/catalog.js";
import type { AppConfig } from "../config.js";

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

export function createModelsRouter(config: AppConfig): Router {
  const router = Router();

  /** فهرست سرویس‌دهنده‌ها + وضعیت پیکربندی سرور */
  router.get("/", (req, res) => {
    requireAuth(req);
    const providers = PROVIDER_ORDER.map((id) => {
      const p = PROVIDER_CATALOG[id];
      const key =
        id === "anthropic"
          ? config.providerKeys.anthropic
          : id === "openai"
            ? config.providerKeys.openai
            : id === "google"
              ? config.providerKeys.google
              : id === "openrouter"
                ? config.providerKeys.openrouter
                : "";
      return { ...p, serverConfigured: id === "demo" ? true : Boolean(key) };
    });
    res.json({ providers, plans: PLANS });
  });

  /** لیست زنده‌ی مدل‌ها برای یک سرویس‌دهنده (با کلید سرور) */
  router.post("/", async (req, res) => {
    requireAuth(req);
    const body = parseOrThrow(modelsRequestSchema, req.body ?? {});
    const p = PROVIDER_CATALOG[body.provider];
    const key =
      body.provider === "anthropic"
        ? config.providerKeys.anthropic
        : body.provider === "openai"
          ? config.providerKeys.openai
          : body.provider === "google"
            ? config.providerKeys.google
            : body.provider === "openrouter"
              ? config.providerKeys.openrouter
              : "";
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
