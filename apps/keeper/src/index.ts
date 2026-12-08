import { buildApp } from "./app";
import { KeeperStore } from "./store";
import {
  createTelegramApi,
  runTelegramPolling,
  type KeeperLogger,
} from "./telegram";
import { startWatcher } from "./watcher";

const store = KeeperStore.open();
const telegram = createTelegramApi(process.env.TELEGRAM_BOT_TOKEN);
const app = buildApp({ store, telegram, logger: true });
const logger = app.log as unknown as KeeperLogger;
const stopWatcher = startWatcher(store, { telegram, logger });

if (telegram.enabled) {
  void runTelegramPolling({ api: telegram, store, logger }).catch((error) => {
    logger.error(
      { reason: error instanceof Error ? error.message : "unknown" },
      "Telegram polling stopped",
    );
  });
}

await app.listen({
  port: Number(process.env.PORT ?? 3001),
  host: "0.0.0.0",
});

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  logger.info({ signal }, "Keeper shutting down");
  stopWatcher();
  await app.close();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
