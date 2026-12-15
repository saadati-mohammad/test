import express from "express";
import helmet from "helmet";
import cors from "cors";
import compression from "compression";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import { pinoHttp } from "pino-http";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { AppConfig } from "./config.js";
import type { Logger } from "./logger.js";
import type { DbClient } from "./db/index.js";
import { AuthService } from "./services/auth.js";
import { attachContext } from "./http/context.js";
import { errorHandler, notFoundHandler } from "./http/error-handler.js";
import { createAuthRouter } from "./routes/auth.js";
import { createChatRouter } from "./routes/chat.js";
import { createConversationsRouter } from "./routes/conversations.js";
import { createModelsRouter } from "./routes/models.js";
import { createUsageRouter } from "./routes/usage.js";
import { createWorkspaceRouter } from "./routes/workspace.js";
import { createAdminRouter } from "./routes/admin.js";
import { createAdminSettingsRouter } from "./routes/admin-settings.js";
import { createHealthRouter } from "./routes/health.js";
import { createPublicRouter } from "./routes/public.js";
import { loadRuntimeSettings } from "./services/runtime-settings.js";

export interface AppDeps {
  db: DbClient;
  config: AppConfig;
  logger: Logger;
}

export function createApp({ db, config, logger }: AppDeps): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  // شناسه‌ی یکتای درخواست
  app.use((req, res, next) => {
    const id = (req.headers["x-request-id"] as string | undefined) ?? randomUUID();
    (req as express.Request).id = id;
    res.setHeader("x-request-id", id);
    next();
  });

  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req as express.Request).id,
      autoLogging: {
        ignore: (req) => req.url?.startsWith("/health") || req.url?.startsWith("/api/health") || false,
      },
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info"),
      serializers: {
        req(req: { id?: string; method?: string; url?: string }) {
          return { id: req.id, method: req.method, url: req.url };
        },
        res(res: { statusCode?: number }) {
          return { statusCode: res.statusCode };
        },
      },
      customSuccessMessage: (req, res) => `${req.method} ${req.url} → ${res.statusCode}`,
      customErrorMessage: (req, res) => `${req.method} ${req.url} → ${res.statusCode}`,
    }),
  );

  app.use(
    helmet({
      contentSecurityPolicy: false, // CSP در لایه‌ی استقرار/CDN تنظیم می‌شود
      crossOriginEmbedderPolicy: false,
    }),
  );

  if (!config.isProd) {
    app.use(
      cors({
        origin: config.corsOrigins,
        credentials: true,
      }),
    );
  }

  app.use(compression());
  app.use(cookieParser());
  app.use(express.json({ limit: "6mb" }));

  // محدودیت نرخ: کلی برای API و سخت‌گیرانه‌تر برای auth
  const apiLimiter = rateLimit({
    windowMs: 60_000,
    limit: 240,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: { code: "rate_limited", message: "تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کن" } },
  });
  const authLimiter = rateLimit({
    windowMs: 10 * 60_000,
    limit: 30,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: { error: { code: "rate_limited", message: "تلاش‌های ورود زیاد بود؛ ۱۰ دقیقه دیگر دوباره امتحان کن" } },
  });
  const chatLimiter = rateLimit({
    windowMs: 60_000,
    limit: 40,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: { code: "rate_limited", message: "سرعت پیام‌ها زیاد است؛ چند لحظه صبر کن" } },
  });
  const leadLimiter = rateLimit({
    windowMs: 10 * 60_000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: { code: "rate_limited", message: "تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کن" } },
  });

  const auth = new AuthService(db, config);
  app.use(attachContext(auth));

  // مسیرهای سلامت
  app.use("/health", createHealthRouter(db, config));
  app.use("/api/health", createHealthRouter(db, config));

  // API عمومی (صفحه‌ی لندینگ؛ بدون احراز هویت)
  app.use("/api/public/contact-sales", leadLimiter);
  app.use("/api/public", createPublicRouter(db, logger));

  // حالت تعمیر: اگر مالک سایت از پنل «کنترل رایوانا» فعالش کرده باشد، همه‌ی درخواست‌های API
  // (به‌جز سلامت و تنظیمات عمومی) با 503 پاسخ می‌گیرند.
  app.use(async (req, res, next) => {
    const p = req.path;
    if (p.startsWith("/api/health") || p === "/health" || p === "/api/public/ui") return next();
    try {
      const runtime = await loadRuntimeSettings(db);
      if (runtime.access.maintenance.enabled) {
        const isAdmin = req.ctx?.user?.role === "admin";
        if (!isAdmin) {
          res.status(503).json({
            error: {
              code: "maintenance",
              message: runtime.access.maintenance.message || "سایت موقتاً در حال به‌روزرسانی است.",
            },
          });
          return;
        }
      }
    } catch {
      /* اگر خواندن تنظیمات ممکن نبود، سرویس را متوقف نکن */
    }
    next();
  });

  // API
  const api = express.Router();
  api.use(apiLimiter);
  api.use("/auth", authLimiter, createAuthRouter({ db, auth, config }));
  api.use("/chat", chatLimiter, createChatRouter({ db, config, logger }));
  api.use("/conversations", createConversationsRouter(db));
  api.use("/models", createModelsRouter(config, db));
  api.use("/usage", createUsageRouter(db));
  api.use("/workspace", createWorkspaceRouter(db, logger));
  api.use("/admin", createAdminRouter(db));
  api.use("/admin/settings", createAdminSettingsRouter(db));
  app.use("/api", api);

  // سرو فایل‌های استاتیک Angular (در پروداکشن یا هر زمان که بیلد وب موجود باشد)
  const webDist = resolve(config.webDist);
  if (existsSync(webDist)) {
    app.use(
      express.static(webDist, {
        index: false,
        maxAge: "1y",
        setHeaders: (res, filePath) => {
          if (filePath.endsWith(".html")) res.setHeader("cache-control", "no-cache");
        },
      }),
    );
    // SPA fallback: مسیرهای غیر-API و بدون پسوند فایل به index.html می‌روند
    app.get(/^(?!\/api|\/health).*/, (req, res, next) => {
      if (req.method !== "GET" && req.method !== "HEAD") return next();
      if (/\.[a-zA-Z0-9]+$/.test(req.path)) return next();
      res.setHeader("cache-control", "no-cache");
      res.sendFile(resolve(webDist, "index.html"));
    });
  } else if (config.isProd) {
    logger.warn({ webDist }, "web dist not found — build the Angular app first (npm run build)");
  }

  app.use(notFoundHandler);
  app.use(errorHandler(logger));

  return app;
}
