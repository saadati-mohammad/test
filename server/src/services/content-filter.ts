/**
 * موتور فیلتر محتوا — مالک سایت می‌تواند از پنل «کنترل رایوانا» فیلترهای ورودی و خروجی را
 * روشن/خاموش کند، واژه‌های ممنوع بگذارد یا قواعد regex بسازد؛ بدون نیاز به تغییر کد.
 */
import type { FilterRule, FilterScopeSettings } from "./runtime-settings.js";

export interface FilterOutcome {
  blocked: boolean;
  /** متن پس از اعمال جایگزینی‌ها */
  text: string;
  /** دلیل بلاک (برچسب قاعده یا واژه) */
  reason?: string;
  /** تعداد اعمال‌شده (جایگزینی یا بلاک) */
  hits: number;
}

/** نرمال‌سازی فارسی: ی/ک عربی، نیم‌فاصله‌ها، ارقام، فاصله‌ها و کوچک‌سازی لاتین */
export function normalizePersian(input: string): string {
  return input
    .replace(/[يىی]/g, "ی")
    .replace(/[كک]/g, "ک")
    .replace(/[ۀةه]/g, "ه")
    .replace(/[أإآا]/g, "ا")
    .replace(/[ؤو]/g, "و")
    // نویسه‌های نامرئی (نیم‌فاصله و کنترل جهت) جداگانه جایگزین می‌شوند
    .replace("\u200c", " ")
    .replace("\u200d", " ")
    .replace("\u200e", " ")
    .replace("\u200f", " ")
    .replace("\u0640", " ")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** آیا واژه‌ی ممنوع در متن (با نرمال‌سازی و مرز واژه) وجود دارد؟ */
export function containsBlockedWord(text: string, words: string[]): string | null {
  const haystack = normalizePersian(text);
  const tokens = haystack.split(" ").filter(Boolean);
  for (const raw of words) {
    const word = normalizePersian(raw);
    if (!word) continue;
    // عبارت‌های چندکلمه‌ای
    if (word.includes(" ")) {
      if (haystack.includes(word)) return raw;
      continue;
    }
    // تک‌واژه: تطبیق دقیق واژه یا پیشوند/پسوند چسبیده (مثل «احمقا»)
    for (const t of tokens) {
      if (t === word) return raw;
      if (t.length > word.length + 2 && (t.startsWith(word) || t.endsWith(word))) {
        // فقط برای واژه‌های نسبتاً بلند برای کاهش مثبت کاذب
        if (word.length >= 4) return raw;
      }
    }
  }
  return null;
}

const ALLOWED_FLAGS = /^[gimsuy]*$/;

export function compileRule(rule: FilterRule): RegExp | null {
  const flags = rule.flags || "gi";
  if (!ALLOWED_FLAGS.test(flags)) return null;
  try {
    // برای جایگزینی سراسری همیشه پرچم g اضافه می‌شود
    const withG = flags.includes("g") ? flags : `${flags}g`;
    return new RegExp(rule.pattern, rule.action === "block" ? flags : withG);
  } catch {
    return null;
  }
}

/**
 * اعمال یک محدوده‌ی فیلتر (ورودی یا خروجی).
 * ترتیب: قواعد block → واژه‌های ممنوع → قواعد replace
 */
export function applyFilter(text: string, cfg: FilterScopeSettings): FilterOutcome {
  if (!cfg.enabled) return { blocked: false, text, hits: 0 };

  let out = text;
  let hits = 0;

  // ۱) قواعد بلاک (regex)
  for (const rule of cfg.rules) {
    if (!rule.enabled || rule.action !== "block") continue;
    const re = compileRule(rule);
    if (!re) continue;
    re.lastIndex = 0;
    if (re.test(out)) {
      return { blocked: true, text: out, reason: rule.label || rule.id, hits: hits + 1 };
    }
  }

  // ۲) واژه‌های ممنوع
  if (cfg.blockedWords.length > 0) {
    const hit = containsBlockedWord(out, cfg.blockedWords);
    if (hit) return { blocked: true, text: out, reason: hit, hits: hits + 1 };
  }

  // ۳) قواعد جایگزینی
  for (const rule of cfg.rules) {
    if (!rule.enabled || rule.action !== "replace") continue;
    const re = compileRule(rule);
    if (!re) continue;
    re.lastIndex = 0;
    const before = out;
    out = out.replace(re, rule.replacement ?? "");
    if (out !== before) hits++;
  }

  return { blocked: false, text: out, hits };
}

/** اعتبارسنجی یک قاعده (برای ذخیره از پنل مدیریت) */
export function validateRule(rule: FilterRule): string | null {
  if (!rule.pattern) return "الگوی قاعده خالی است";
  if (!ALLOWED_FLAGS.test(rule.flags || "gi")) return "پرچم‌های مجاز: g i m s u";
  try {
    new RegExp(rule.pattern, (rule.flags || "gi").replace("y", ""));
  } catch (err) {
    return err instanceof Error ? `الگوی regex نامعتبر: ${err.message}` : "الگوی regex نامعتبر است";
  }
  return null;
}

/** کمکی برای تست‌ها: آیا در متن الگوی escape شده پیدا می‌شود؟ */
export function containsLiteral(text: string, literal: string): boolean {
  return new RegExp(escapeRegExp(literal), "i").test(text);
}
