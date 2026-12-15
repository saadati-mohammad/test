/**
 * تنظیمات زمان‌اجرا (Runtime Settings) — لایه‌ی کنترلی که مالک سایت می‌تواند بدون دیپلوی مجدد
 * از پنل «کنترل رایوانا» تغییر دهد: پرامپت سیستم، فیلترهای ورودی/خروجی، مسیریابی مدل،
 * قطع سرویس‌دهنده‌های بیرونی، حالت تعمیر و ثبت‌نام، و پیام سراسری.
 */
import type { DbClient } from "../db/index.js";
import { DEFAULT_SYSTEM_PROMPT, type ProviderId } from "../../../shared/catalog.js";

export type FilterRuleScope = "input" | "output" | "both";

export interface FilterRule {
  id: string;
  label: string;
  /** الگوی regex (بدون اسلش) */
  pattern: string;
  /** پرچم‌های regex مجاز: g i m s u */
  flags: string;
  /** جایگزین (وقتی action = replace) */
  replacement: string;
  /** replace: جایگزینی متن؛ block: رد کردن کل پیام */
  action: "replace" | "block";
  scope: FilterRuleScope;
  enabled: boolean;
}

export interface FilterScopeSettings {
  enabled: boolean;
  /** واژه‌های ممنوع (تطبیق واژه‌ی کامل، با نرمال‌سازی ی/ک و نیم‌فاصله) */
  blockedWords: string[];
  /** پیامی که کاربر هنگام بلاک شدن می‌بیند */
  blockMessage: string;
  /** قواعد regex سفارشی */
  rules: FilterRule[];
}

export interface RuntimeSettings {
  prompts: {
    /** خالی = پرامپت پیش‌فرض رایوانا */
    systemPrompt: string;
  };
  generation: {
    /** null = مقدار انتخابی کاربر اعمال می‌شود؛ عدد = مقدار اجباری سرور */
    temperature: number | null;
    maxTokens: number | null;
    thinking: boolean | null;
    /** قطع کامل سرویس‌دهنده‌های بیرونی (Claude/GPT/Gemini/OpenRouter) */
    disableExternalProviders: boolean;
  };
  filters: {
    input: FilterScopeSettings;
    output: FilterScopeSettings;
  };
  model: {
    provider: ProviderId;
    model: string;
    /** نامی که در رابط کاربری نمایش داده می‌شود */
    label: string;
  };
  access: {
    registrationOpen: boolean;
    maintenance: {
      enabled: boolean;
      message: string;
    };
  };
  announcement: {
    enabled: boolean;
    text: string;
  };
}

export const DEFAULT_RUNTIME_SETTINGS: RuntimeSettings = {
  prompts: { systemPrompt: "" },
  generation: { temperature: null, maxTokens: null, thinking: null, disableExternalProviders: false },
  filters: {
    input: {
      enabled: false,
      blockedWords: [],
      blockMessage: "این پیام با قوانین محتوایی این سایت مغایرت دارد.",
      rules: [],
    },
    output: {
      enabled: false,
      blockedWords: [],
      blockMessage: "",
      rules: [],
    },
  },
  model: { provider: "demo", model: "rayvana-demo-1", label: "رایوانا" },
  access: { registrationOpen: true, maintenance: { enabled: false, message: "سایت موقتاً در حال به‌روزرسانی است؛ کمی بعد دوباره سر بزن." } },
  announcement: { enabled: false, text: "" },
};

type Json = Record<string, unknown>;

function isPlainObject(v: unknown): v is Json {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** ادغام عمیق: آبجکت‌ها بازگشتی ادغام می‌شوند، آرایه‌ها و مقادیر ساده جایگزین می‌شوند */
export function deepMerge<T>(base: T, patch: unknown): T {
  if (!isPlainObject(patch)) return base;
  const out: Json = isPlainObject(base) ? { ...(base as Json) } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const current = out[key];
    if (isPlainObject(value) && isPlainObject(current)) {
      out[key] = deepMerge(current, value);
    } else if (value !== null && isPlainObject(value) && !isPlainObject(current)) {
      // اگر کلید در پایه نبود، همان آبجکت را کپی می‌کنیم تا از الگوی پیش‌فرض جدا باشد
      out[key] = deepMerge({}, value);
    } else {
      out[key] = value;
    }
  }
  return out as T;
}

/** تنظیمات ذخیره‌شده را با مقادیر پیش‌فرض کامل می‌کند */
export function withDefaults(stored: unknown): RuntimeSettings {
  return deepMerge(structuredClone(DEFAULT_RUNTIME_SETTINGS), stored);
}

export interface RuntimeSettingsRecord {
  settings: RuntimeSettings;
  updatedAt: string | null;
  updatedByEmail: string | null;
}

export async function loadRuntimeSettings(db: DbClient): Promise<RuntimeSettings> {
  try {
    const { rows } = await db.query<{ settings: unknown }>(`SELECT settings FROM runtime_settings WHERE id = 1`);
    return withDefaults(rows[0]?.settings ?? {});
  } catch {
    // اگر جدول هنوز ساخته نشده (مثلاً پیش از مایگریشن) پیش‌فرض‌ها را برگردان
    return withDefaults({});
  }
}

export async function loadRuntimeSettingsRecord(db: DbClient): Promise<RuntimeSettingsRecord> {
  try {
    const { rows } = await db.query<{ settings: unknown; updated_at: Date; updated_by_email: string | null }>(
      `SELECT r.settings, r.updated_at, u.email AS updated_by_email
         FROM runtime_settings r LEFT JOIN users u ON u.id = r.updated_by
        WHERE r.id = 1`,
    );
    const row = rows[0];
    return {
      settings: withDefaults(row?.settings ?? {}),
      updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
      updatedByEmail: row?.updated_by_email ?? null,
    };
  } catch {
    return { settings: withDefaults({}), updatedAt: null, updatedByEmail: null };
  }
}

export async function saveRuntimeSettings(
  db: DbClient,
  patch: unknown,
  actorUserId: string | null,
): Promise<RuntimeSettings> {
  const current = await loadRuntimeSettings(db);
  const merged = deepMerge(current, patch);
  await db.query(
    `INSERT INTO runtime_settings (id, settings, updated_by, updated_at)
     VALUES (1, $1::jsonb, $2, now())
     ON CONFLICT (id) DO UPDATE SET settings = $1::jsonb, updated_by = $2, updated_at = now()`,
    [JSON.stringify(merged), actorUserId],
  );
  return merged;
}

export async function resetRuntimeSettings(db: DbClient, actorUserId: string | null): Promise<RuntimeSettings> {
  return saveRuntimeSettings(db, structuredClone(DEFAULT_RUNTIME_SETTINGS), actorUserId);
}

/** پرامپت سیستم مؤثر: مقدار سفارشی یا پیش‌فرض رایوانا */
export function effectiveSystemPrompt(settings: RuntimeSettings): string {
  const custom = settings.prompts.systemPrompt.trim();
  return custom || DEFAULT_SYSTEM_PROMPT;
}

/** سرویس‌دهنده‌ی بیرونی = هر چیزی جز مدل داخلی (demo) و مدل محلی خودمیزبان */
export function isExternalProvider(provider: ProviderId): boolean {
  return provider !== "demo" && provider !== "local";
}
