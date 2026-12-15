/**
 * تفکیک دو سایت روی یک پروژه‌ی Vercel بر اساس دامنه:
 *  - https://rayvana.vercel.app        → صفحه‌ی لندینگ کسب‌وکار (بازاریابی، قیمت‌ها، تماس فروش)
 *  - https://rayvana-chat.vercel.app   → اپلیکیشن چت (ورود، گفت‌وگو، فضای کاری، مدیریت)
 *
 * در محیط توسعه (localhost) هر دو در دسترس‌اند: ریشه = چت، `/landing` = لندینگ.
 */

export type SiteKind = "landing" | "app";

/** دامنه‌های لندینگ — ریشه‌ی سایت کسب‌وکار */
export const LANDING_HOSTS = ["rayvana.vercel.app", "www.rayvana.vercel.app"];

/** آدرس عمومی دو سایت (برای لینک‌های بین‌دامنه‌ای) */
export const LANDING_URL = "https://rayvana.vercel.app";
export const CHAT_URL = "https://rayvana-chat.vercel.app";

export function hostKind(hostname: string): SiteKind {
  const host = hostname.toLowerCase();
  return LANDING_HOSTS.includes(host) ? "landing" : "app";
}

export function currentHostKind(): SiteKind {
  return hostKind(typeof window === "undefined" ? "" : window.location.hostname);
}

export function isLandingSite(): boolean {
  return currentHostKind() === "landing";
}

/** آدرس صفحه‌ی ورود اپ چت: در لندینگ پروداکشن به دامنه‌ی چت، در توسعه‌ی محلی نسبی */
export function chatPath(path: string, kind: SiteKind = currentHostKind()): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return kind === "landing" ? `${CHAT_URL}${clean}` : clean;
}

/** آدرس صفحه‌ی اصلی لندینگ برای لینک‌های داخل اپ چت */
export function landingPath(path = "/", kind: SiteKind = currentHostKind()): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return kind === "landing" ? clean : "/landing";
}

/**
 * لینک صفحه‌ی لندینگ از داخل اپ چت:
 *  - روی دامنه‌ی چت پروداکشن → به دامنه‌ی مستقل لندینگ
 *  - در توسعه‌ی محلی / پیش‌نمایش → مسیر داخلی /landing
 */
export function landingHref(path = "/", hostname?: string): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  const host = (hostname ?? (typeof window === "undefined" ? "" : window.location.hostname)).toLowerCase();
  if (hostKind(host) === "landing") return clean;
  if (host === "rayvana-chat.vercel.app") return `${LANDING_URL}${clean === "/" ? "" : clean}`;
  return "/landing";
}

export function landingAbsoluteUrl(path = "/"): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return `${LANDING_URL}${clean === "/" ? "" : clean}`;
}
