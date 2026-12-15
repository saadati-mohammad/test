import { Router } from "express";
import type { DbClient } from "../db/index.js";
import type { AppConfig } from "../config.js";
import type { Logger } from "../logger.js";
import { parseOrThrow, chatRequestSchema } from "../http/validation.js";
import { requireAuth } from "../http/context.js";
import { badRequest, quotaExceeded } from "../http/errors.js";
import { ConversationService, deriveTitle } from "../services/conversations.js";
import { recordUsage } from "../services/usage.js";
import { chunkText, generateDemoReply } from "../ai/demo-engine.js";
import { streamProvider, withTokenAccounting } from "../ai/providers.js";
import type { ChatTurn, ProviderId, StreamEvent } from "../ai/types.js";
import { PROVIDER_CATALOG } from "../../../shared/catalog.js";
import { applyFilter } from "../services/content-filter.js";
import { effectiveSystemPrompt, isExternalProvider, loadRuntimeSettings } from "../services/runtime-settings.js";

export interface ChatDeps {
  db: DbClient;
  config: AppConfig;
  logger: Logger;
}

function sse(ev: StreamEvent): string {
  return `data: ${JSON.stringify(ev)}\n\n`;
}

function keyFor(provider: ProviderId, config: AppConfig): string {
  switch (provider) {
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

function estimateInputTokens(messages: ChatTurn[], systemPrompt: string): number {
  const t = systemPrompt.length + messages.reduce((a, m) => a + m.content.length, 0);
  return Math.ceil(t / 4);
}

export function createChatRouter({ db, config, logger }: ChatDeps): Router {
  const router = Router();
  const conversations = new ConversationService(db);

  router.post("/", async (req, res) => {
    const user = requireAuth(req);
    const body = parseOrThrow(chatRequestSchema, req.body);
    const provider = body.provider;
    const info = PROVIDER_CATALOG[provider];

    if (!info) throw badRequest("سرویس‌دهنده نامعتبر است");

    // تنظیمات زمان‌اجرا (لایه‌ی کنترلی مالک سایت: پرامپت، فیلترها، مسدودسازی سرویس‌دهنده‌ها)
    const runtime = await loadRuntimeSettings(db);

    if (runtime.generation.disableExternalProviders && isExternalProvider(provider)) {
      throw badRequest("سرویس‌دهنده‌های بیرونی در این سایت غیرفعال شده‌اند؛ از مدل داخلی یا محلی استفاده کن.");
    }

    // بررسی سهمیه‌ی مصرف فضای کاری
    const remaining = user.monthlyTokenQuota - user.tokensUsed;
    if (remaining <= 0 && provider !== "demo") {
      throw quotaExceeded();
    }

    const apiKey = keyFor(provider, config);
    if (provider !== "demo" && provider !== "local" && !apiKey) {
      throw badRequest(
        `کلید ${info.nameFa} روی سرور تنظیم نشده است. مدیر سیستم باید ${provider.toUpperCase()}_API_KEY را ثبت کند.`,
      );
    }
    if (provider === "local" && !config.localAiUrl) {
      throw badRequest(
        "آدرس مدل محلی روی سرور تنظیم نشده است. مدیر سیستم باید LOCAL_AI_URL را ثبت کند (مثلاً http://127.0.0.1:11434/v1).",
      );
    }

    // گفت‌وگو را پیدا/بساز
    let conversationId = body.conversationId ?? null;
    let createdNew = false;
    if (conversationId) {
      await conversations.getOwned(user.id, conversationId);
    } else {
      const conv = await conversations.create(user.id, user.workspaceId, {
        provider,
        model: body.model,
      });
      conversationId = conv.id;
      createdNew = true;
    }

    // پیام‌های ارسالی را ذخیره کن (فقط آخرین پیام کاربر، چون کلاینت تاریخچه را می‌فرستد)
    const last = body.messages[body.messages.length - 1];
    if (!last || last.role !== "user") throw badRequest("آخرین پیام باید از طرف کاربر باشد");

    // فیلتر ورودی (قابل تنظیم از پنل کنترل): واژه‌های ممنوع و regex
    const inputFilter = applyFilter(last.content, runtime.filters.input);
    if (inputFilter.blocked) {
      logger.info({ conversationId, reason: inputFilter.reason }, "chat input blocked by content filter");
      throw badRequest(runtime.filters.input.blockMessage || "این پیام با قوانین محتوایی این سایت مغایرت دارد.");
    }

    const userMsg = await conversations.appendMessage(conversationId, {
      role: "user",
      content: inputFilter.text,
      attachments: last.attachments,
    });

    if (createdNew) {
      await conversations.touchTitleIfDefault(user.id, conversationId, deriveTitle(last.content || "پیوست"));
    }

    const history: ChatTurn[] = body.messages.map((m, i) => ({
      role: m.role,
      // آخرین پیام کاربر با نسخه‌ی فیلترشده جایگزین می‌شود تا مدل هم همان را ببیند
      content: i === body.messages.length - 1 ? inputFilter.text : m.content,
      attachments: m.attachments,
    }));
    const systemPrompt = effectiveSystemPrompt(runtime);

    // پارامترهای تولید: اگر مالک سایت مقدار اجباری گذاشته باشد، همان اعمال می‌شود
    const temperature = runtime.generation.temperature ?? body.temperature;
    const maxTokens = runtime.generation.maxTokens ?? body.maxTokens;
    const thinking = runtime.generation.thinking ?? body.thinking;

    // هدرهای SSE
    res.status(200);
    res.setHeader("content-type", "text/event-stream; charset=utf-8");
    res.setHeader("cache-control", "no-cache, no-transform");
    res.setHeader("connection", "keep-alive");
    res.setHeader("x-accel-buffering", "no");
    res.flushHeaders?.();

    const controller = new AbortController();
    req.on("close", () => controller.abort());

    const startedAt = Date.now();
    let assistantText = "";
    let inputTokens = 0;
    let outputTokens = 0;
    let stopReason: string | undefined;
    let streamError: string | undefined;

    /** فیلتر خروجی روی هر تکه‌ی استریم (جایگزینی regex؛ در صورت بلاک، متن با پیام جایگزین می‌شود) */
    const filterChunk = (text: string): string => {
      if (!runtime.filters.output.enabled) return text;
      const out = applyFilter(text, runtime.filters.output);
      if (out.blocked) return runtime.filters.output.blockMessage || "";
      return out.text;
    };

    const send = (ev: StreamEvent) => {
      if (res.writableEnded) return;
      if (ev.type === "text") {
        const filtered = filterChunk(ev.text);
        if (!filtered) return;
        res.write(sse({ ...ev, text: filtered }));
        return;
      }
      res.write(sse(ev));
    };

    try {
      // رخداد آغازین: شناسه‌ی گفت‌وگو و پیام کاربر
      send({ type: "meta", conversationId, userMessageId: userMsg.id });

      if (provider === "demo") {
        const reply = generateDemoReply(history, systemPrompt);
        assistantText = "";
        for (const chunk of chunkText(reply.text, 2)) {
          if (controller.signal.aborted) break;
          const filtered = filterChunk(chunk);
          assistantText += filtered;
          if (filtered) send({ type: "text", text: filtered });
          await new Promise((r) => setTimeout(r, 12));
        }
        inputTokens = estimateInputTokens(history, systemPrompt);
        outputTokens = Math.ceil(reply.text.length / 4);
        stopReason = "end_turn";
      } else {
        const inner = streamProvider(
          provider,
          {
            model: body.model,
            apiKey,
            systemPrompt,
            temperature,
            maxTokens,
            thinking,
            messages: history,
            localBaseUrl: config.localAiUrl || undefined,
          },
          controller.signal,
        );
        for await (const ev of withTokenAccounting(inner, history, systemPrompt)) {
          if (ev.type === "text") assistantText += filterChunk(ev.text);
          if (ev.type === "done") {
            inputTokens = ev.inputTokens ?? estimateInputTokens(history, systemPrompt);
            outputTokens = ev.outputTokens ?? Math.ceil(assistantText.length / 4);
            stopReason = ev.stopReason;
          }
          send(ev);
        }
      }
    } catch (err) {
      streamError = err instanceof Error ? err.message : "خطای ناشناخته";
      logger.error({ err, conversationId, provider }, "chat stream failed");
      send({ type: "error", message: streamError });
    }

    const latencyMs = Date.now() - startedAt;

    // ذخیره‌ی پاسخ دستیار و ثبت مصرف (حتی در صورت خطا یا توقف)
    try {
      await conversations.appendMessage(conversationId, {
        role: "assistant",
        content: assistantText,
        model: body.model,
        provider,
        stopReason: streamError ? "error" : stopReason ?? (controller.signal.aborted ? "aborted" : "end_turn"),
        inputTokens,
        outputTokens,
        latencyMs,
      });
      await recordUsage(db, {
        userId: user.id,
        workspaceId: user.workspaceId,
        conversationId,
        provider,
        model: body.model,
        inputTokens,
        outputTokens,
        latencyMs,
        error: streamError ?? null,
      });
    } catch (err) {
      logger.error({ err, conversationId }, "failed to persist assistant message");
    }

    if (!res.writableEnded) {
      send({ type: "done", stopReason, inputTokens, outputTokens });
      res.end();
    }
  });

  return router;
}
