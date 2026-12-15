import type { ChatRequestBody, Role, StreamEvent } from "@/lib/types";

type Turn = {
  role: Role;
  content: string;
  attachments?: ChatRequestBody["messages"][number]["attachments"];
};

export interface ProviderRequest {
  model: string;
  apiKey: string;
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  thinking?: boolean;
  messages: Turn[];
}

export interface ParsedEvent {
  text?: string;
  thinking?: string;
  error?: string;
  stopReason?: string;
}

/** به‌صورت SSE خطوط `data: {...}` را می‌خواند و به رویدادهای معنادار تبدیل می‌کند */
async function* readSSE(
  body: ReadableStream<Uint8Array>,
  parse: (json: any) => ParsedEvent | null,
): AsyncGenerator<ParsedEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let idx: number;
      while ((idx = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line || line.startsWith(":") || line.startsWith("event:")) continue;
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          const json = JSON.parse(payload);
          const parsed = parse(json);
          if (parsed) yield parsed;
        } catch {
          // نادیده گرفتن خطوط ناقص
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/* ---------------------------------- Anthropic ---------------------------------- */

function toAnthropicMessages(messages: Turn[]) {
  return messages.map((m) => {
    const images = (m.attachments ?? []).filter((a) => a.isImage && a.content.startsWith("data:"));
    const texts = (m.attachments ?? [])
      .filter((a) => !a.isImage && a.content)
      .map(
        (a) =>
          `<attachment name="${a.name}">\n${a.content.slice(0, 30000)}\n</attachment>`,
      );
    const contentText = [m.content, ...texts].filter(Boolean).join("\n\n");

    if (images.length === 0) {
      return { role: m.role, content: contentText };
    }
    const content: any[] = [];
    for (const img of images) {
      const match = /^data:([^;]+);base64,(.*)$/s.exec(img.content);
      if (match) {
        content.push({
          type: "image",
          source: { type: "base64", media_type: match[1], data: match[2] },
        });
      }
    }
    if (contentText) content.push({ type: "text", text: contentText });
    return { role: m.role, content };
  });
}

export async function* streamAnthropic(
  req: ProviderRequest,
  signal: AbortSignal,
): AsyncGenerator<StreamEvent> {
  const payload: Record<string, unknown> = {
    model: req.model,
    max_tokens: req.maxTokens,
    system: req.systemPrompt,
    stream: true,
    messages: toAnthropicMessages(req.messages),
  };
  // حالت «فکر کردن» برای مدل‌های Claude 4+ (budget باید کمتر از max_tokens باشد)
  const supportsThinking = /claude-(opus|sonnet|haiku)-4|claude-3-7/.test(req.model);
  if (req.thinking && supportsThinking && req.maxTokens > 2048) {
    payload.thinking = { type: "enabled", budget_tokens: Math.min(2048, req.maxTokens - 1024) };
  } else {
    payload.temperature = req.temperature;
  }

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      "x-api-key": req.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok || !res.body) {
    const err = await res.text().catch(() => "");
    throw new ProviderError(res.status, err);
  }

  for await (const ev of readSSE(res.body, (j) => {
    if (j.type === "content_block_delta") {
      if (j.delta?.type === "text_delta") return { text: j.delta.text };
      if (j.delta?.type === "thinking_delta") return { thinking: j.delta.thinking };
    }
    if (j.type === "message_delta" && j.delta?.stop_reason) {
      return { stopReason: j.delta.stop_reason };
    }
    return null;
  })) {
    if (ev.text) yield { type: "text", text: ev.text };
    else if (ev.thinking) yield { type: "thinking", text: ev.thinking };
    else if (ev.stopReason) yield { type: "done", stopReason: ev.stopReason };
  }
}

/* ---------------------------------- OpenAI-compatible ---------------------------------- */

function toOpenAIMessages(systemPrompt: string, messages: Turn[]) {
  const out: any[] = [{ role: "system", content: systemPrompt }];
  for (const m of messages) {
    const images = (m.attachments ?? []).filter((a) => a.isImage && a.content.startsWith("data:"));
    const texts = (m.attachments ?? [])
      .filter((a) => !a.isImage && a.content)
      .map((a) => `<attachment name="${a.name}">\n${a.content.slice(0, 30000)}\n</attachment>`);
    const contentText = [m.content, ...texts].filter(Boolean).join("\n\n");

    if (images.length === 0) {
      out.push({ role: m.role, content: contentText });
    } else {
      const parts: any[] = [{ type: "text", text: contentText || " " }];
      for (const img of images) parts.push({ type: "image_url", image_url: { url: img.content } });
      out.push({ role: m.role, content: parts });
    }
  }
  return out;
}

export async function* streamOpenAICompatible(
  req: ProviderRequest,
  signal: AbortSignal,
  baseUrl: string,
  extraHeaders: Record<string, string> = {},
): AsyncGenerator<StreamEvent> {
  const isReasoning = /^(o\d|gpt-5)/.test(req.model);
  const body: Record<string, unknown> = {
    model: req.model,
    stream: true,
    messages: toOpenAIMessages(req.systemPrompt, req.messages),
  };
  if (isReasoning) {
    body.max_completion_tokens = req.maxTokens;
  } else {
    body.max_tokens = req.maxTokens;
    body.temperature = req.temperature;
  }

  const res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${req.apiKey}`,
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok || !res.body) {
    const err = await res.text().catch(() => "");
    throw new ProviderError(res.status, err);
  }

  for await (const ev of readSSE(res.body, (j) => {
    const choice = j.choices?.[0];
    if (!choice) return null;
    const delta = choice.delta ?? {};
    if (delta.content) return { text: delta.content };
    if (delta.reasoning) return { thinking: delta.reasoning };
    if (delta.reasoning_content) return { thinking: delta.reasoning_content };
    if (choice.finish_reason) return { stopReason: choice.finish_reason };
    return null;
  })) {
    if (ev.text) yield { type: "text", text: ev.text };
    else if (ev.thinking) yield { type: "thinking", text: ev.thinking };
    else if (ev.stopReason) yield { type: "done", stopReason: ev.stopReason };
  }
}

/* ---------------------------------- Google Gemini ---------------------------------- */

function toGeminiContents(messages: Turn[]) {
  return messages.map((m) => {
    const images = (m.attachments ?? []).filter((a) => a.isImage && a.content.startsWith("data:"));
    const texts = (m.attachments ?? [])
      .filter((a) => !a.isImage && a.content)
      .map((a) => `<attachment name="${a.name}">\n${a.content.slice(0, 30000)}\n</attachment>`);
    const contentText = [m.content, ...texts].filter(Boolean).join("\n\n");

    const parts: any[] = [];
    if (contentText) parts.push({ text: contentText });
    for (const img of images) {
      const match = /^data:([^;]+);base64,(.*)$/s.exec(img.content);
      if (match) {
        parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
      }
    }
    return { role: m.role === "assistant" ? "model" : "user", parts };
  });
}

export async function* streamGoogle(
  req: ProviderRequest,
  signal: AbortSignal,
): AsyncGenerator<StreamEvent> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    req.model,
  )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(req.apiKey)}`;

  const res = await fetch(url, {
    method: "POST",
    signal,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: req.systemPrompt }] },
      contents: toGeminiContents(req.messages),
      generationConfig: {
        temperature: req.temperature,
        maxOutputTokens: req.maxTokens,
      },
    }),
  });

  if (!res.ok || !res.body) {
    const err = await res.text().catch(() => "");
    throw new ProviderError(res.status, err);
  }

  for await (const ev of readSSE(res.body, (j) => {
    const parts = j.candidates?.[0]?.content?.parts ?? [];
    const text = parts.map((p: any) => p.text ?? "").join("");
    const finish = j.candidates?.[0]?.finishReason;
    if (text) return { text };
    if (finish) return { stopReason: String(finish).toLowerCase() };
    return null;
  })) {
    if (ev.text) yield { type: "text", text: ev.text };
    else if (ev.stopReason) yield { type: "done", stopReason: ev.stopReason };
  }
}

/* ---------------------------------- Errors ---------------------------------- */

export class ProviderError extends Error {
  status: number;
  constructor(status: number, rawBody: string) {
    let message = `خطا از سمت سرویس (کد ${status})`;
    try {
      const j = JSON.parse(rawBody);
      const m = j?.error?.message || j?.message || j?.error;
      if (typeof m === "string" && m) message = m;
    } catch {
      if (rawBody && rawBody.length < 400) message = rawBody;
    }
    if (status === 401 || status === 403) {
      message = `کلید API نامعتبر است یا دسترسی ندارد. (${message})`;
    } else if (status === 404) {
      message = `مدل یا مسیر پیدا نشد: ${message}`;
    } else if (status === 429) {
      message = `محدودیت نرخ یا اعتبار تمام شده: ${message}`;
    }
    super(message);
    this.name = "ProviderError";
    this.status = status;
  }
}
