import { ProviderError, estimateTokens } from "./types.js";
import type { ChatTurn, ParsedEvent, ProviderRequest, StreamEvent } from "./types.js";

/* ------------------------------ SSE reader ------------------------------ */

async function* readSSE(
  body: ReadableStream<Uint8Array>,
  parse: (json: Record<string, unknown>) => ParsedEvent | null,
): AsyncGenerator<ParsedEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    for (;;) {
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
          const parsed = parse(JSON.parse(payload) as Record<string, unknown>);
          if (parsed) yield parsed;
        } catch {
          // خطوط ناقص نادیده گرفته می‌شوند
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/* ------------------------------ Anthropic ------------------------------ */

function toAnthropicMessages(messages: ChatTurn[]) {
  return messages.map((m) => {
    const images = (m.attachments ?? []).filter((a) => a.isImage && a.content.startsWith("data:"));
    const texts = (m.attachments ?? [])
      .filter((a) => !a.isImage && a.content)
      .map((a) => `<attachment name="${a.name}">\n${a.content.slice(0, 30000)}\n</attachment>`);
    const contentText = [m.content, ...texts].filter(Boolean).join("\n\n");

    if (images.length === 0) return { role: m.role, content: contentText };

    const content: unknown[] = [];
    for (const img of images) {
      const match = /^data:([^;]+);base64,(.*)$/s.exec(img.content);
      if (match?.[1] && match[2]) {
        content.push({ type: "image", source: { type: "base64", media_type: match[1], data: match[2] } });
      }
    }
    if (contentText) content.push({ type: "text", text: contentText });
    return { role: m.role, content };
  });
}

export async function* streamAnthropic(req: ProviderRequest, signal: AbortSignal): AsyncGenerator<StreamEvent> {
  const payload: Record<string, unknown> = {
    model: req.model,
    max_tokens: req.maxTokens,
    system: req.systemPrompt,
    stream: true,
    messages: toAnthropicMessages(req.messages),
  };
  const supportsThinking = /claude-(opus|sonnet|haiku)-4|claude-3-7/.test(req.model);
  if (req.thinking && supportsThinking && req.maxTokens > 2048) {
    payload["thinking"] = { type: "enabled", budget_tokens: Math.min(2048, req.maxTokens - 1024) };
  } else {
    payload["temperature"] = req.temperature;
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

  if (!res.ok || !res.body) throw new ProviderError(res.status, await res.text().catch(() => ""));

  let inputTokens: number | undefined;
  let outputTokens: number | undefined;

  for await (const ev of readSSE(res.body, (j) => {
    if (j["type"] === "message_start") {
      const usage = (j["message"] as Record<string, unknown> | undefined)?.["usage"] as
        | Record<string, number>
        | undefined;
      return { inputTokens: usage?.["input_tokens"] };
    }
    if (j["type"] === "content_block_delta") {
      const delta = j["delta"] as Record<string, unknown> | undefined;
      if (delta?.["type"] === "text_delta" && typeof delta["text"] === "string") return { text: delta["text"] };
      if (delta?.["type"] === "thinking_delta" && typeof delta["thinking"] === "string")
        return { thinking: delta["thinking"] };
    }
    if (j["type"] === "message_delta") {
      const usage = j["usage"] as Record<string, number> | undefined;
      const delta = j["delta"] as Record<string, unknown> | undefined;
      return {
        stopReason: typeof delta?.["stop_reason"] === "string" ? delta["stop_reason"] : undefined,
        outputTokens: usage?.["output_tokens"],
      };
    }
    return null;
  })) {
    if (ev.inputTokens) inputTokens = ev.inputTokens;
    if (ev.outputTokens) outputTokens = ev.outputTokens;
    if (ev.text) yield { type: "text", text: ev.text };
    else if (ev.thinking) yield { type: "thinking", text: ev.thinking };
    else if (ev.stopReason || outputTokens) {
      yield { type: "done", stopReason: ev.stopReason, inputTokens, outputTokens };
    }
  }
}

/* ------------------------------ OpenAI-compatible ------------------------------ */

function toOpenAIMessages(systemPrompt: string, messages: ChatTurn[]) {
  const out: unknown[] = [{ role: "system", content: systemPrompt }];
  for (const m of messages) {
    const images = (m.attachments ?? []).filter((a) => a.isImage && a.content.startsWith("data:"));
    const texts = (m.attachments ?? [])
      .filter((a) => !a.isImage && a.content)
      .map((a) => `<attachment name="${a.name}">\n${a.content.slice(0, 30000)}\n</attachment>`);
    const contentText = [m.content, ...texts].filter(Boolean).join("\n\n");

    if (images.length === 0) {
      out.push({ role: m.role, content: contentText });
    } else {
      const parts: unknown[] = [{ type: "text", text: contentText || " " }];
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
    stream_options: { include_usage: true },
    messages: toOpenAIMessages(req.systemPrompt, req.messages),
  };
  if (isReasoning) {
    body["max_completion_tokens"] = req.maxTokens;
  } else {
    body["max_tokens"] = req.maxTokens;
    body["temperature"] = req.temperature;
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

  if (!res.ok || !res.body) throw new ProviderError(res.status, await res.text().catch(() => ""));

  for await (const ev of readSSE(res.body, (j) => {
    const usage = j["usage"] as Record<string, number> | undefined;
    const choice = (j["choices"] as Array<Record<string, unknown>> | undefined)?.[0];
    if (!choice) {
      if (usage) return { inputTokens: usage["prompt_tokens"], outputTokens: usage["completion_tokens"] };
      return null;
    }
    const delta = (choice["delta"] as Record<string, unknown> | undefined) ?? {};
    const out: ParsedEvent = {};
    if (typeof delta["content"] === "string" && delta["content"]) out.text = delta["content"];
    if (typeof delta["reasoning"] === "string" && delta["reasoning"]) out.thinking = delta["reasoning"];
    if (typeof delta["reasoning_content"] === "string" && delta["reasoning_content"])
      out.thinking = delta["reasoning_content"];
    if (typeof choice["finish_reason"] === "string" && choice["finish_reason"])
      out.stopReason = choice["finish_reason"];
    if (usage) {
      out.inputTokens = usage["prompt_tokens"];
      out.outputTokens = usage["completion_tokens"];
    }
    return Object.keys(out).length > 0 ? out : null;
  })) {
    if (ev.text) yield { type: "text", text: ev.text };
    if (ev.thinking) yield { type: "thinking", text: ev.thinking };
    if (ev.stopReason || ev.inputTokens || ev.outputTokens) {
      yield {
        type: "done",
        stopReason: ev.stopReason,
        inputTokens: ev.inputTokens,
        outputTokens: ev.outputTokens,
      };
    }
  }
}

/* ------------------------------ Google Gemini ------------------------------ */

function toGeminiContents(messages: ChatTurn[]) {
  return messages.map((m) => {
    const images = (m.attachments ?? []).filter((a) => a.isImage && a.content.startsWith("data:"));
    const texts = (m.attachments ?? [])
      .filter((a) => !a.isImage && a.content)
      .map((a) => `<attachment name="${a.name}">\n${a.content.slice(0, 30000)}\n</attachment>`);
    const contentText = [m.content, ...texts].filter(Boolean).join("\n\n");

    const parts: unknown[] = [];
    if (contentText) parts.push({ text: contentText });
    for (const img of images) {
      const match = /^data:([^;]+);base64,(.*)$/s.exec(img.content);
      if (match?.[1] && match[2]) parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
    }
    return { role: m.role === "assistant" ? "model" : "user", parts };
  });
}

export async function* streamGoogle(req: ProviderRequest, signal: AbortSignal): AsyncGenerator<StreamEvent> {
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
      generationConfig: { temperature: req.temperature, maxOutputTokens: req.maxTokens },
    }),
  });

  if (!res.ok || !res.body) throw new ProviderError(res.status, await res.text().catch(() => ""));

  let inputTokens: number | undefined;
  let outputTokens: number | undefined;

  for await (const ev of readSSE(res.body, (j) => {
    const usage = j["usageMetadata"] as Record<string, number> | undefined;
    const candidate = (j["candidates"] as Array<Record<string, unknown>> | undefined)?.[0];
    const content = candidate?.["content"] as { parts?: Array<{ text?: string }> } | undefined;
    const text = (content?.parts ?? []).map((p) => p.text ?? "").join("");
    const finish = candidate?.["finishReason"];
    const out: ParsedEvent = {};
    if (text) out.text = text;
    if (typeof finish === "string") out.stopReason = finish.toLowerCase();
    if (usage) {
      out.inputTokens = usage["promptTokenCount"];
      out.outputTokens = usage["candidatesTokenCount"];
    }
    return Object.keys(out).length > 0 ? out : null;
  })) {
    if (ev.inputTokens) inputTokens = ev.inputTokens;
    if (ev.outputTokens) outputTokens = ev.outputTokens;
    if (ev.text) yield { type: "text", text: ev.text };
    if (ev.stopReason) {
      yield { type: "done", stopReason: ev.stopReason, inputTokens, outputTokens };
    }
  }
}

/* ------------------------------ Dispatch + token accounting ------------------------------ */

export function streamProvider(
  provider: "anthropic" | "openai" | "google" | "openrouter" | "local",
  req: ProviderRequest,
  signal: AbortSignal,
): AsyncGenerator<StreamEvent> {
  switch (provider) {
    case "anthropic":
      return streamAnthropic(req, signal);
    case "google":
      return streamGoogle(req, signal);
    case "openrouter":
      return streamOpenAICompatible(req, signal, "https://openrouter.ai/api/v1", {
        "http-referer": "https://rayvana.vercel.app",
        "x-title": "Rayvana",
      });
    case "local": {
      // مدل محلیِ خودمیزبان: هر سرویس سازگار با OpenAI (Ollama با /v1، llama.cpp، vLLM، LM Studio)
      const base = (req.localBaseUrl ?? "http://127.0.0.1:11434/v1").replace(/\/$/, "");
      return streamOpenAICompatible(req, signal, base, req.apiKey ? { "x-api-key": req.apiKey } : {});
    }
    default:
      return streamOpenAICompatible(req, signal, "https://api.openai.com/v1");
  }
}

/**
 * استریم را می‌پیچد و اگر سرویس توکن‌ها را گزارش نکند، تخمین می‌زند تا مصرف کاربر دقیق ثبت شود.
 */
export async function* withTokenAccounting(
  inner: AsyncGenerator<StreamEvent>,
  messages: ChatTurn[],
  systemPrompt: string,
): AsyncGenerator<StreamEvent> {
  const promptTokens = estimateTokens(systemPrompt) + messages.reduce((acc, m) => acc + estimateTokens(m.content), 0);
  let outputSoFar = "";
  let finalEmitted = false;
  let lastStopReason: string | undefined;

  for await (const ev of inner) {
    if (ev.type === "text") {
      outputSoFar += ev.text;
      yield ev;
    } else if (ev.type === "done") {
      finalEmitted = true;
      lastStopReason = ev.stopReason ?? lastStopReason;
      yield {
        type: "done",
        stopReason: ev.stopReason,
        inputTokens: ev.inputTokens ?? promptTokens,
        outputTokens: ev.outputTokens ?? estimateTokens(outputSoFar),
      };
    } else {
      yield ev;
    }
  }
  if (!finalEmitted) {
    yield {
      type: "done",
      stopReason: lastStopReason,
      inputTokens: promptTokens,
      outputTokens: estimateTokens(outputSoFar),
    };
  }
}
