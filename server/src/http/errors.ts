export class HttpError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message = "درخواست نامعتبر است", details?: unknown) =>
  new HttpError(400, "bad_request", message, details);
export const unauthorized = (message = "برای ادامه باید وارد حساب شوی") =>
  new HttpError(401, "unauthorized", message);
export const forbidden = (message = "دسترسی به این بخش مجاز نیست") =>
  new HttpError(403, "forbidden", message);
export const notFound = (message = "موردی پیدا نشد") => new HttpError(404, "not_found", message);
export const conflict = (message = "این مورد از قبل وجود دارد") => new HttpError(409, "conflict", message);
export const tooManyRequests = (message = "تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کن") =>
  new HttpError(429, "rate_limited", message);
export const quotaExceeded = (message = "سهمیه‌ی مصرف ماهانه‌ات تمام شده است") =>
  new HttpError(402, "quota_exceeded", message);
export const upstreamError = (message: string, details?: unknown) =>
  new HttpError(502, "upstream_error", message, details);
