import type { ProviderConfig, ProviderId } from "./types";

export const PROVIDERS: Record<ProviderId, ProviderConfig> = {
  demo: {
    id: "demo",
    name: "Rayan Demo",
    nameFa: "رایان (نسخه نمایشی)",
    description:
      "بدون نیاز به کلید API — یک مدل نمایشی داخلی برای تست رابط کاربری، استریم، مارک‌داون و کد.",
    baseUrl: "",
    requiresKey: false,
    keyPlaceholder: "لازم نیست",
    docsUrl: "",
    supportsVision: false,
    models: ["rayan-demo-1"],
  },
  anthropic: {
    id: "anthropic",
    name: "Anthropic Claude",
    nameFa: "Anthropic (کلاد)",
    description:
      "مدل‌های Claude شرکت Anthropic — همان هوش مصنوعی کلاد. با کلید API از console.anthropic.com.",
    baseUrl: "https://api.anthropic.com/v1",
    modelsUrl: "https://api.anthropic.com/v1/models",
    requiresKey: true,
    keyPlaceholder: "sk-ant-...",
    docsUrl: "https://console.anthropic.com/settings/keys",
    supportsVision: true,
    models: [
      "claude-opus-4-5",
      "claude-sonnet-4-5",
      "claude-haiku-4-5",
      "claude-3-7-sonnet-latest",
      "claude-3-5-haiku-latest",
    ],
  },
  openai: {
    id: "openai",
    name: "OpenAI",
    nameFa: "OpenAI (GPT)",
    description: "مدل‌های GPT شرکت OpenAI از طریق platform.openai.com.",
    baseUrl: "https://api.openai.com/v1",
    modelsUrl: "https://api.openai.com/v1/models",
    requiresKey: true,
    keyPlaceholder: "sk-...",
    docsUrl: "https://platform.openai.com/api-keys",
    supportsVision: true,
    models: ["gpt-4.1", "gpt-4.1-mini", "gpt-4o", "gpt-4o-mini", "o3", "o4-mini"],
  },
  google: {
    id: "google",
    name: "Google Gemini",
    nameFa: "Google Gemini",
    description: "مدل‌های Gemini شرکت گوگل از طریق Google AI Studio.",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    modelsUrl: "https://generativelanguage.googleapis.com/v1beta/models",
    requiresKey: true,
    keyPlaceholder: "AIza...",
    docsUrl: "https://aistudio.google.com/apikey",
    supportsVision: true,
    models: [
      "gemini-2.5-pro",
      "gemini-2.5-flash",
      "gemini-2.0-flash",
      "gemini-2.5-flash-lite",
    ],
  },
  openrouter: {
    id: "openrouter",
    name: "OpenRouter",
    nameFa: "OpenRouter (همه مدل‌ها)",
    description:
      "دسترسی به ده‌ها مدل از جمله Claude و GPT با یک کلید واحد از openrouter.ai.",
    baseUrl: "https://openrouter.ai/api/v1",
    modelsUrl: "https://openrouter.ai/api/v1/models",
    requiresKey: true,
    keyPlaceholder: "sk-or-...",
    docsUrl: "https://openrouter.ai/keys",
    supportsVision: true,
    models: [
      "anthropic/claude-sonnet-4.5",
      "anthropic/claude-opus-4.5",
      "openai/gpt-4.1",
      "google/gemini-2.5-pro",
      "deepseek/deepseek-chat-v3-0324",
    ],
  },
};

export const PROVIDER_ORDER: ProviderId[] = [
  "demo",
  "anthropic",
  "openai",
  "google",
  "openrouter",
];

export const DEFAULT_SYSTEM_PROMPT = `تو «رایان» هستی؛ یک دستیار هوشمند، دقیق، صمیمی و فارسی‌زبان که الهام‌گرفته از سبک گفت‌وگوی Claude است.

قواعد پاسخ‌دهی:
- به زبان کاربر پاسخ بده. اگر کاربر فارسی نوشت، فارسیِ روان و طبیعی بنویس.
- پاسخ‌ها را روشن، ساخت‌یافته و بدون حاشیه‌ی اضافه بنویس. برای توضیحات طولانی از تیتر، فهرست و نمونه‌کد استفاده کن.
- کدها را همیشه داخل بلوک کد (با ذکر زبان) قرار بده.
- اگر چیزی را نمی‌دانی یا مطمئن نیستی، صادقانه بگو؛ حدس را به‌عنوان واقعیت جا نزن.
- در پرسش‌های پیچیده، اول کوتاه فکر کن و مرحله‌به‌مرحله پاسخ بده.
- مودب، بی‌طرف و امن باش.`;
