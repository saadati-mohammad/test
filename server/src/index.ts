import { loadConfig } from "./config.js";
import { createLogger } from "./logger.js";
import { openDatabase, runMigrations } from "./db/index.js";
import { seedDevData } from "./db/seed.js";
import { createApp } from "./app.js";

async function main() {
  const config = loadConfig();
  const logger = createLogger(config);
  logger.info({ env: config.env, port: config.port }, "starting Rayvana server");

  const db = await openDatabase(config, logger);
  await runMigrations(db, logger);
  await seedDevData(db, config, logger);

  const app = createApp({ db, config, logger });
  const server = app.listen(config.port, "0.0.0.0", () => {
    logger.info({ port: config.port }, `Rayvana API listening on http://0.0.0.0:${config.port}`);
    if (!config.isProd) {
      logger.info("demo accounts: admin@rayvana.local / demo@rayvana.local — password: rayvana-demo-1234");
    }
  });

  // خاموشی تدریجی
  const shutdown = async (signal: string) => {
    logger.info({ signal }, "shutting down");
    server.close(async () => {
      await db.close().catch(() => undefined);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err) => {
  console.error("fatal startup error:", err);
  process.exit(1);
});
