import { NextRequest } from "next/server";
import { chunkText, generateDemoReply } from "@/lib/demo-engine";
import {
  ProviderError,
  streamAnthropic,
  streamGoogle,
  streamOpenAICompatible,
  type ProviderRequest,
} from "@/lib/server/providers";
import type { ChatRequestBody, ProviderId, StreamEvent } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

function sseLine(event: StreamEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

function envKeyFor(provider: ProviderId): string {
  const env: Record<string, string | undefined> = {
    anthropic: process.env.ANTHROPIC_API_KEY,
    openai: process.env.OPENAI_API_KEY,
    google: process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY,
    openrouter: process.env.OPENROUTER_API_KEY,
  };
  return (env[provider] ?? "").trim();
}

function errorMessage(err: unknown): string {
  if (err instanceof ProviderError) return err.message;
  if (err instanceof Error) {
    if (/fetch failed|ENOTFOUND|ECONNREFUSED|network|socket/i.test(err.message)) {
      return "ارتباط با سرویس هوش مصنوعی برقرار نشد. اتصال اینترنت یا دسترسی سرور را بررسی کنید.";
    }
    if (err.name === "AbortError") return "درخواست متوقف شد.";
    return err.message;
  }
  return "خطای ناشناخته رخ داد.";
}

const SSE_HEADERS = {
  "content-type": "text/event-stream; charset=utf-8",
  "cache-control": "no-cache, no-transform",
  connection: "keep-alive",
  "x-accel-buffering": "no",
} as const;

export async function POST(req: NextRequest) {
  let body: ChatRequestBody;
  try {
    body = (await req.json()) as ChatRequestBody;
  } catch {
    return Response.json({ error: "بدنه درخواست نامعتبر است." }, { status: 400 });
  }

  const { provider, model, systemPrompt, temperature, maxTokens, messages } = body;
  if (!provider || !model || !Array.isArray(messages) || messages.length === 0) {
    return Response.json({ error: "پارامترهای درخواست ناقص است." }, { status: 400 });
  }

  const isDemo = provider === "demo";
  const apiKey = (body.apiKey || envKeyFor(provider)).trim();

  if (!isDemo && !apiKey) {
    return Response.json(
      { error: "کلید API برای این سرویس تنظیم نشده است. در تنظیمات (⚙️) کلید را وارد کنید." },
      { status: 400 },
    );
  }

  const controller = new AbortController();
  req.signal.addEventListener("abort", () => controller.abort());

  const stream = new ReadableStream<Uint8Array>({
    async start(streamController) {
      const encoder = new TextEncoder();
      const send = (ev: StreamEvent) => {
        try {
          streamController.enqueue(encoder.encode(sseLine(ev)));
        } catch {
          /* stream closed */
        }
      };

      try {
        if (isDemo) {
          const reply = generateDemoReply(
            messages.map((m) => ({ role: m.role, content: m.content })),
            systemPrompt,
          );
          for (const chunk of chunkText(reply.text, 2)) {
            if (controller.signal.aborted) break;
            send({ type: "text", text: chunk });
            await new Promise((r) => setTimeout(r, 16));
          }
          send({ type: "done", stopReason: "end_turn" });
        } else {
          const providerReq: ProviderRequest = {
            model,
            apiKey,
            systemPrompt,
            temperature,
            maxTokens,
            thinking: body.thinking,
            messages,
          };

          const events =
            provider === "anthropic"
              ? streamAnthropic(providerReq, controller.signal)
              : provider === "google"
                ? streamGoogle(providerReq, controller.signal)
                : streamOpenAICompatible(
                    providerReq,
                    controller.signal,
                    provider === "openrouter"
                      ? "https://openrouter.ai/api/v1"
                      : "https://api.openai.com/v1",
                    provider === "openrouter"
                      ? { "http-referer": "https://rayan-chat.local", "x-title": "Rayan AI" }
                      : {},
                  );

          let sentDone = false;
          for await (const ev of events) {
            send(ev);
            if (ev.type === "done") sentDone = true;
          }
          if (!sentDone) send({ type: "done" });
        }
      } catch (err) {
        if (!(err instanceof Error && err.name === "AbortError")) {
          send({ type: "error", message: errorMessage(err) });
        }
      } finally {
        try {
          streamController.close();
        } catch {
          /* already closed */
        }
      }
    },
    cancel() {
      controller.abort();
    },
  });

  return new Response(stream, { headers: SSE_HEADERS });
}
