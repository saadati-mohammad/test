import { NextRequest } from "next/server";
import { PROVIDERS } from "@/lib/providers";
import type { ProviderId } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ModelInfo {
  id: string;
  label?: string;
}

async function listAnthropic(key: string): Promise<ModelInfo[]> {
  const res = await fetch("https://api.anthropic.com/v1/models?limit=100", {
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return (json.data ?? []).map((m: any) => ({
    id: m.id,
    label: m.display_name,
  }));
}

async function listOpenAI(key: string): Promise<ModelInfo[]> {
  const res = await fetch("https://api.openai.com/v1/models", {
    headers: { authorization: `Bearer ${key}` },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return (json.data ?? [])
    .map((m: any) => ({ id: m.id as string }))
    .filter((m: ModelInfo) => /^(gpt|o\d|chatgpt)/.test(m.id) && !/embed|tts|whisper|dall|audio|moderation|realtime|search|image/.test(m.id))
    .sort((a: ModelInfo, b: ModelInfo) => a.id.localeCompare(b.id));
}

async function listOpenRouter(key: string): Promise<ModelInfo[]> {
  const res = await fetch("https://openrouter.ai/api/v1/models", {
    headers: key ? { authorization: `Bearer ${key}` } : {},
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return (json.data ?? []).map((m: any) => ({ id: m.id, label: m.name }));
}

async function listGoogle(key: string): Promise<ModelInfo[]> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}&pageSize=200`,
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return (json.models ?? [])
    .filter((m: any) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
    .map((m: any) => ({
      id: String(m.name ?? "").replace(/^models\//, ""),
      label: m.displayName,
    }))
    .filter((m: ModelInfo) => /gemini/.test(m.id));
}

export async function POST(req: NextRequest) {
  let body: { provider?: ProviderId; apiKey?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "درخواست نامعتبر" }, { status: 400 });
  }

  const provider = body.provider;
  if (!provider || !PROVIDERS[provider]) {
    return Response.json({ error: "سرویس نامعتبر است" }, { status: 400 });
  }

  const config = PROVIDERS[provider];
  const key = (body.apiKey || "").trim();
  if (config.requiresKey && !key) {
    return Response.json({ models: config.models.map((id) => ({ id })) });
  }

  try {
    let models: ModelInfo[] = [];
    if (provider === "anthropic") models = await listAnthropic(key);
    else if (provider === "openai") models = await listOpenAI(key);
    else if (provider === "openrouter") models = await listOpenRouter(key);
    else if (provider === "google") models = await listGoogle(key);
    else models = config.models.map((id) => ({ id }));

    if (models.length === 0) {
      models = config.models.map((id) => ({ id }));
    }
    return Response.json({ models });
  } catch (err) {
    return Response.json({
      models: config.models.map((id) => ({ id })),
      warning: err instanceof Error ? err.message : "خطا در دریافت لیست مدل‌ها",
    });
  }
}
