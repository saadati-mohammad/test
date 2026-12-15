import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { HttpError } from "./errors.js";
import type { Logger } from "../logger.js";

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({ error: { code: "not_found", message: "مسیر مورد نظر پیدا نشد" } });
}

export function errorHandler(logger: Logger) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) {
      // در استریم SSE اگر هدرها ارسال شده باشند فقط قطع می‌کنیم
      res.end();
      return;
    }

    let status = 500;
    let code = "internal_error";
    let message = "خطای داخلی سرور رخ داد";
    let details: unknown;

    if (err instanceof HttpError) {
      status = err.status;
      code = err.code;
      message = err.message;
      details = err.details;
    } else if (err instanceof ZodError) {
      status = 400;
      code = "validation_error";
      message = err.issues[0]?.message ?? "داده‌های ورودی نامعتبر است";
      details = err.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    } else if (err instanceof SyntaxError && "body" in err) {
      status = 400;
      code = "invalid_json";
      message = "بدنه‌ی درخواست JSON معتبر نیست";
    }

    if (status >= 500) {
      logger.error({ err, requestId: req.id, url: req.originalUrl }, "unhandled error");
    } else {
      logger.debug({ code, status, requestId: req.id }, message);
    }

    res.status(status).json({
      error: {
        code,
        message,
        ...(details ? { details } : {}),
        requestId: req.id,
      },
    });
  };
}
