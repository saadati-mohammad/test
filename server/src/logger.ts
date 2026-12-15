import { pino } from "pino";
import type { AppConfig } from "./config.js";

export function createLogger(config: AppConfig) {
  const isDev = !config.isProd && config.env !== "test";
  return pino({
    level: config.logLevel,
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "res.headers['set-cookie']",
        "*.apiKey",
        "*.password",
        "*.secret",
      ],
      censor: "[redacted]",
    },
    ...(isDev
      ? {
          transport: {
            target: "pino-pretty",
            options: { colorize: true, translateTime: "HH:MM:ss", ignore: "pid,hostname" },
          },
        }
      : {}),
  });
}

export type Logger = ReturnType<typeof createLogger>;
