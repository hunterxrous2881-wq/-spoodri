import { startBot } from "./lib/bot";
import { logger } from "./lib/logger";

process.on("unhandledRejection", (err) => {
  logger.error({ err }, "Unhandled rejection");
});
process.on("uncaughtException", (err) => {
  logger.error({ err }, "Uncaught exception");
  process.exit(1);
});

logger.info("Starting Discord bot…");

startBot().catch((err) => {
  logger.error({ err }, "Bot failed to start");
  process.exit(1);
});
