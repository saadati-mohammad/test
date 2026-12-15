export type Role = "user" | "assistant";

export interface Attachment {
  /** نام فایل */
  name: string;
  /** نوع MIME */
  mime: string;
  /** اندازه به بایت */
  size: number;
  /** محتوای متنی (برای فایل‌های متنی/کد) یا data URL (برای تصویر) */
  content: string;
  /** آیا تصویر است؟ */
  isImage?: boolean;
}

export interface Message {
  id: string;
  role: Role;
  content: string;
  attachments?: Attachment[];
  createdAt: number;
  /** مدل تولیدکننده، برای نمایش زیر پیام */
  model?: string;
  /** دلیل توقف (stop / length / error) */
  stopReason?: string;
  /** متن خطا در صورت بروز مشکل */
  error?: string;
}

export interface Conversation {
  id: string;
  title: string;
  messages: Message[];
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
}

export type ProviderId = "anthropic" | "openai" | "google" | "openrouter" | "demo";

export interface ProviderConfig {
  id: ProviderId;
  name: string;
  nameFa: string;
  description: string;
  baseUrl: string;
  /** آدرس دریافت لیست مدل‌ها (در صورت پشتیبانی) */
  modelsUrl?: string;
  requiresKey: boolean;
  keyPlaceholder: string;
  docsUrl: string;
  supportsVision: boolean;
  /** مدل‌های پیشنهادی ثابت */
  models: string[];
}

export interface Settings {
  provider: ProviderId;
  model: string;
  apiKeys: Partial<Record<ProviderId, string>>;
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  streaming: boolean;
  thinking: boolean;
}

export type StreamEvent =
  | { type: "text"; text: string }
  | { type: "thinking"; text: string }
  | { type: "error"; message: string }
  | { type: "done"; stopReason?: string };

export interface ChatRequestBody {
  provider: ProviderId;
  model: string;
  apiKey?: string;
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  thinking?: boolean;
  streaming?: boolean;
  messages: {
    role: Role;
    content: string;
    attachments?: Attachment[];
  }[];
}
