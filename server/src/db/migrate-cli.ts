import { loadConfig } from "../config.js";
import { createLogger } from "../logger.js";
import { openDatabase, runMigrations } from "./index.js";

async function main() {
  const config = loadConfig();
  const logger = createLogger(config);
  const db = await openDatabase(config, logger);
  await runMigrations(db, logger);
  await db.close();
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
