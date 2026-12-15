export type Role = "user" | "assistant";

export interface Attachment {
  name: string;
  mime: string;
  size: number;
  content: string;
  isImage?: boolean;
}

export interface ChatTurn {
  role: Role;
  content: string;
  attachments?: Attachment[];
}

export interface ProviderRequest {
  model: string;
  apiKey: string;
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  thinking?: boolean;
  messages: ChatTurn[];
  /** آدرس سرویس محلی سازگار با OpenAI (فقط برای provider = local) */
  localBaseUrl?: string;
}

export interface ParsedEvent {
  text?: string;
  thinking?: string;
  error?: string;
  stopReason?: string;
  inputTokens?: number;
  outputTokens?: number;
}

export type StreamEvent =
  | { type: "text"; text: string }
  | { type: "thinking"; text: string }
  | { type: "error"; message: string }
  | { type: "done"; stopReason?: string; inputTokens?: number; outputTokens?: number }
  | { type: "meta"; conversationId: string | null; userMessageId: string };

export type ProviderId = "demo" | "local" | "anthropic" | "openai" | "google" | "openrouter";

export class ProviderError extends Error {
  status: number;
  constructor(status: number, rawBody: string) {
    let message = `خطا از سمت سرویس (کد ${status})`;
    try {
      const j = JSON.parse(rawBody) as Record<string, unknown>;
      const err = j["error"] as Record<string, unknown> | string | undefined;
      const m = typeof err === "string" ? err : (err?.["message"] as string | undefined) ?? (j["message"] as string | undefined);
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

export function estimateTokens(text: string): number {
  // تخمین سریع: هر ~۴ کاراکتر یک توکن (برای فارسی کمی بیشتر)
  if (!text) return 0;
  const persianChars = (text.match(/[\u0600-\u06FF]/g) ?? []).length;
  const otherChars = text.length - persianChars;
  return Math.max(1, Math.ceil(persianChars / 2.2 + otherChars / 4));
}
