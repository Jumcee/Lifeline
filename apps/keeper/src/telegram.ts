import type { KeeperStore } from "./store";

export interface TelegramButton {
  text: string;
  url: string;
}

export interface TelegramSendResult {
  sent: boolean;
  reason?: string;
  messageId?: number;
}

export interface TelegramUpdate {
  update_id: number;
  message?: {
    chat?: { id?: number | string };
    text?: string;
  };
}

export interface TelegramApi {
  enabled: boolean;
  sendMessage(
    chatId: string,
    text: string,
    button?: TelegramButton,
  ): Promise<TelegramSendResult>;
  getUpdates(
    offset: number,
    timeoutSeconds?: number,
  ): Promise<{ ok: boolean; updates: TelegramUpdate[]; reason?: string }>;
}

export interface KeeperLogger {
  info(details: unknown, message?: string): void;
  warn(details: unknown, message?: string): void;
  error(details: unknown, message?: string): void;
}

type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

const TELEGRAM_API = "https://api.telegram.org";

export function createTelegramApi(
  token: string | undefined,
  fetchImpl: FetchLike = fetch,
): TelegramApi {
  const enabled = Boolean(token);
  const base = token ? `${TELEGRAM_API}/bot${token}` : "";

  return {
    enabled,
    async sendMessage(chatId, text, button) {
      if (!token) {
        return {
          sent: false,
          reason: "TELEGRAM_BOT_TOKEN is not configured",
        };
      }
      try {
        const response = await fetchImpl(`${base}/sendMessage`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text,
            disable_web_page_preview: true,
            ...(button
              ? {
                  reply_markup: {
                    inline_keyboard: [[{ text: button.text, url: button.url }]],
                  },
                }
              : {}),
          }),
          signal: AbortSignal.timeout(15_000),
        });
        const body = (await response.json()) as {
          ok?: boolean;
          description?: string;
          result?: { message_id?: number };
        };
        if (!response.ok || body.ok !== true) {
          return {
            sent: false,
            reason: body.description ?? `Telegram HTTP ${response.status}`,
          };
        }
        return { sent: true, messageId: body.result?.message_id };
      } catch (error) {
        return {
          sent: false,
          reason:
            error instanceof Error ? error.message : "Telegram request failed",
        };
      }
    },
    async getUpdates(offset, timeoutSeconds = 25) {
      if (!token) {
        return {
          ok: false,
          updates: [],
          reason: "TELEGRAM_BOT_TOKEN is not configured",
        };
      }
      try {
        const query = new URLSearchParams({
          offset: String(offset),
          timeout: String(timeoutSeconds),
          allowed_updates: JSON.stringify(["message"]),
        });
        const response = await fetchImpl(`${base}/getUpdates?${query}`, {
          signal: AbortSignal.timeout((timeoutSeconds + 10) * 1_000),
        });
        const body = (await response.json()) as {
          ok?: boolean;
          description?: string;
          result?: TelegramUpdate[];
        };
        if (!response.ok || body.ok !== true) {
          return {
            ok: false,
            updates: [],
            reason: body.description ?? `Telegram HTTP ${response.status}`,
          };
        }
        return { ok: true, updates: body.result ?? [] };
      } catch (error) {
        return {
          ok: false,
          updates: [],
          reason:
            error instanceof Error ? error.message : "Telegram poll failed",
        };
      }
    },
  };
}

export function handleTelegramStart(
  store: KeeperStore,
  text: string,
  chatId: string,
  now = Date.now(),
): string {
  const match = text.trim().match(/^\/start(?:@\w+)?(?:\s+(\S+))?$/i);
  if (!match) {
    return "Send /start <token> with the one-time token from Lifeline.";
  }
  const token = match[1];
  if (!token) {
    return "Open Lifeline, create a Telegram link token, then send /start <token>.";
  }
  const result = store.consumeLink(token, chatId, now);
  if (!result.ok) return `⚠️ ${result.reason}`;
  return `✅ Lifeline linked to ${result.authority}.\nAlerts for this wallet will arrive here.`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Long-poll Telegram when a bot token is available. Never starts on its own. */
export async function runTelegramPolling(options: {
  api: TelegramApi;
  store: KeeperStore;
  logger: KeeperLogger;
  now?: () => number;
}): Promise<void> {
  const { api, store, logger } = options;
  const now = options.now ?? Date.now;
  if (!api.enabled) {
    logger.warn(
      { service: "lifeline-keeper" },
      "Telegram polling disabled: no bot token",
    );
    return;
  }
  logger.info({ service: "lifeline-keeper" }, "Telegram polling started");
  let offset = 0;
  for (;;) {
    const result = await api.getUpdates(offset);
    if (!result.ok) {
      logger.warn({ reason: result.reason }, "Telegram poll failed; retrying");
      await delay(3_000);
      continue;
    }
    for (const update of result.updates) {
      offset = Math.max(offset, update.update_id + 1);
      const chatId = update.message?.chat?.id;
      const text = update.message?.text;
      if (chatId === undefined || !text) continue;
      const reply = handleTelegramStart(store, text, String(chatId), now());
      const sent = await api.sendMessage(String(chatId), reply);
      if (!sent.sent) {
        logger.warn({ reason: sent.reason }, "Telegram link reply failed");
      }
    }
    if (result.updates.length === 0) await delay(500);
  }
}
