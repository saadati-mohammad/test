/** کاتالوگ مشترک سرویس‌دهنده‌ها — هم سرور و هم کلاینت از این استفاده می‌کنند */

export type ProviderId = "demo" | "local" | "anthropic" | "openai" | "google" | "openrouter";

export interface ProviderInfo {
  id: ProviderId;
  name: string;
  nameFa: string;
  description: string;
  requiresKey: boolean;
  supportsVision: boolean;
  models: string[];
  docsUrl: string;
  /** آیا کلید سرویس روی سرور ثبت شده (پر می‌شود توسط API) */
  serverConfigured?: boolean;
}

export const PROVIDER_CATALOG: Record<ProviderId, ProviderInfo> = {
  demo: {
    id: "demo",
    name: "Rayvana Demo",
    nameFa: "رایوانا (نسخه نمایشی)",
    description: "مدل نمایشی داخلی — بدون کلید API، مناسب تست و شروع سریع.",
    requiresKey: false,
    supportsVision: false,
    models: ["rayvana-demo-1"],
    docsUrl: "",
  },
  local: {
    id: "local",
    name: "Rayvana Local (Ollama)",
    nameFa: "رایوانا محلی (مدل روی سرور خودت)",
    description: "مدل رایوانا که روی سرور خودت اجرا می‌شود (Ollama / vLLM سازگار با OpenAI) — بدون اینترنت بیرونی.",
    requiresKey: false,
    supportsVision: false,
    models: ["rayvana-1"],
    docsUrl: "https://ollama.com",
  },
  anthropic: {
    id: "anthropic",
    name: "Anthropic Claude",
    nameFa: "Anthropic (کلاد)",
    description: "مدل‌های Claude — دقیق‌ترین گزینه برای کدنویسی و تحلیل.",
    requiresKey: true,
    supportsVision: true,
    models: ["claude-sonnet-4-5", "claude-opus-4-5", "claude-haiku-4-5", "claude-3-7-sonnet-latest"],
    docsUrl: "https://console.anthropic.com/settings/keys",
  },
  openai: {
    id: "openai",
    name: "OpenAI",
    nameFa: "OpenAI (GPT)",
    description: "مدل‌های GPT-4.1 و o3 برای استدلال و چت عمومی.",
    requiresKey: true,
    supportsVision: true,
    models: ["gpt-4.1", "gpt-4.1-mini", "gpt-4o", "gpt-4o-mini", "o3", "o4-mini"],
    docsUrl: "https://platform.openai.com/api-keys",
  },
  google: {
    id: "google",
    name: "Google Gemini",
    nameFa: "Google Gemini",
    description: "مدل‌های Gemini با پنجره‌ی زمینه‌ی بزرگ و سرعت بالا.",
    requiresKey: true,
    supportsVision: true,
    models: ["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.0-flash", "gemini-2.5-flash-lite"],
    docsUrl: "https://aistudio.google.com/apikey",
  },
  openrouter: {
    id: "openrouter",
    name: "OpenRouter",
    nameFa: "OpenRouter (همه مدل‌ها)",
    description: "دسترسی به ده‌ها مدل از جمله Claude و GPT با یک کلید واحد.",
    requiresKey: true,
    supportsVision: true,
    models: [
      "anthropic/claude-sonnet-4.5",
      "anthropic/claude-opus-4.5",
      "openai/gpt-4.1",
      "google/gemini-2.5-pro",
      "deepseek/deepseek-chat-v3-0324",
    ],
    docsUrl: "https://openrouter.ai/keys",
  },
};

export const PROVIDER_ORDER: ProviderId[] = ["demo", "local", "anthropic", "openai", "google", "openrouter"];

export const DEFAULT_SYSTEM_PROMPT = `تو «رایوانا» هستی؛ یک دستیار هوشمند، دقیق، صمیمی و فارسی‌زبان که الهام‌گرفته از سبک گفت‌وگوی Claude است.

قواعد پاسخ‌دهی:
- به زبان کاربر پاسخ بده. اگر کاربر فارسی نوشت، فارسیِ روان و طبیعی بنویس.
- پاسخ‌ها را روشن، ساخت‌یافته و بدون حاشیه‌ی اضافه بنویس. برای توضیحات طولانی از تیتر، فهرست و نمونه‌کد استفاده کن.
- کدها را همیشه داخل بلوک کد (با ذکر زبان) قرار بده.
- اگر چیزی را نمی‌دانی یا مطمئن نیستی، صادقانه بگو؛ حدس را به‌عنوان واقعیت جا نزن.
- مودب، بی‌طرف و امن باش.`;

export interface PlanInfo {
  id: "free" | "pro" | "team" | "enterprise";
  nameFa: string;
  priceMonthlyTomans: number;
  tokenQuota: number;
  features: string[];
}

export const PLANS: PlanInfo[] = [
  {
    id: "free",
    nameFa: "رایگان",
    priceMonthlyTomans: 0,
    tokenQuota: 100_000,
    features: ["۱۰۰ هزار توکن در ماه", "دسترسی به مدل نمایشی", "تاریخچه‌ی گفت‌وگو", "۱ فضای کاری"],
  },
  {
    id: "pro",
    nameFa: "حرفه‌ای",
    priceMonthlyTomans: 290_000,
    tokenQuota: 2_500_000,
    features: ["۲.۵ میلیون توکن در ماه", "همه‌ی مدل‌ها (Claude, GPT, Gemini)", "پیوست تصویر و فایل", "حالت فکر کردن", "پشتیبانی اولویت‌دار"],
  },
  {
    id: "team",
    nameFa: "تیمی",
    priceMonthlyTomans: 990_000,
    tokenQuota: 10_000_000,
    features: ["۱۰ میلیون توکن در ماه", "تا ۱۰ عضو تیم", "مدیریت متمرکز مصرف", "گزارش‌های استفاده", "SSO آماده"],
  },
  {
    id: "enterprise",
    nameFa: "سازمانی",
    priceMonthlyTomans: -1,
    tokenQuota: 100_000_000,
    features: ["سهمیه‌ی اختصاصی", "استقرار اختصاصی / On-Premise", "SLA و پشتیبانی ۲۴/۷", "آموزش تیم"],
  },
];

export function planById(id: string): PlanInfo {
  return PLANS.find((p) => p.id === id) ?? PLANS[0]!;
}
