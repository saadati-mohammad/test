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
import { DEFAULT_SYSTEM_PROMPT, PROVIDER_CATALOG } from "../../../shared/catalog.js";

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

    // بررسی سهمیه‌ی مصرف فضای کاری
    const remaining = user.monthlyTokenQuota - user.tokensUsed;
    if (remaining <= 0 && provider !== "demo") {
      throw quotaExceeded();
    }

    const apiKey = keyFor(provider, config);
    if (provider !== "demo" && !apiKey) {
      throw badRequest(
        `کلید ${info.nameFa} روی سرور تنظیم نشده است. مدیر سیستم باید ${provider.toUpperCase()}_API_KEY را ثبت کند.`,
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

    const userMsg = await conversations.appendMessage(conversationId, {
      role: "user",
      content: last.content,
      attachments: last.attachments,
    });

    if (createdNew) {
      await conversations.touchTitleIfDefault(user.id, conversationId, deriveTitle(last.content || "پیوست"));
    }

    const history: ChatTurn[] = body.messages.map((m) => ({
      role: m.role,
      content: m.content,
      attachments: m.attachments,
    }));
    const systemPrompt = DEFAULT_SYSTEM_PROMPT;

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

    const send = (ev: StreamEvent) => {
      if (!res.writableEnded) res.write(sse(ev));
    };

    try {
      // رخداد آغازین: شناسه‌ی گفت‌وگو و پیام کاربر
      send({ type: "meta", conversationId, userMessageId: userMsg.id });

      if (provider === "demo") {
        const reply = generateDemoReply(history, systemPrompt);
        assistantText = reply.text;
        for (const chunk of chunkText(reply.text, 2)) {
          if (controller.signal.aborted) break;
          send({ type: "text", text: chunk });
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
            temperature: body.temperature,
            maxTokens: body.maxTokens,
            thinking: body.thinking,
            messages: history,
          },
          controller.signal,
        );
        for await (const ev of withTokenAccounting(inner, history, systemPrompt)) {
          if (ev.type === "text") assistantText += ev.text;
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
