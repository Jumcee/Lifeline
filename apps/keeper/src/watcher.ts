import {
  loadLivePortfolio,
  type LivePortfolioPayload,
} from "@lifeline/core/phoenix";
import { transition } from "@lifeline/core/alerts";
import { severityForPolicy } from "./evaluate";
import { formatAlertMessage, formatRecoveryMessage } from "./message";
import type { KeeperPolicy, KeeperStore } from "./store";
import type { KeeperLogger, TelegramApi, TelegramSendResult } from "./telegram";

export interface WatcherDependencies {
  telegram: TelegramApi;
  logger?: KeeperLogger;
  loadPortfolio?: (authority: string) => Promise<LivePortfolioPayload>;
  webBaseUrl?: () => string;
  now?: () => number;
}

export interface EvaluationOutcome {
  authority: string;
  severity?: string;
  event?: string;
  sent: boolean;
  reason?: string;
  stale?: boolean;
  delivery?: TelegramSendResult;
}

const silentLogger: KeeperLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

function webBaseUrl(): string {
  return process.env.WEB_BASE_URL ?? "http://localhost:3000";
}

/** Evaluate one policy with the real Phoenix snapshot and alert state machine. */
export async function evaluatePolicy(
  store: KeeperStore,
  policy: KeeperPolicy,
  dependencies: WatcherDependencies,
): Promise<EvaluationOutcome> {
  const now = dependencies.now ?? Date.now;
  const logger = dependencies.logger ?? silentLogger;
  const load = dependencies.loadPortfolio ?? loadLivePortfolio;
  const authority = policy.authority;
  const evaluatedAt = now();
  let payload: LivePortfolioPayload;
  try {
    payload = await load(authority);
  } catch (error) {
    const reason =
      error instanceof Error ? error.message : "Phoenix load failed";
    store.setPolicyState(authority, policy.state, {
      evaluatedAt,
      error: reason,
    });
    logger.warn({ authority, reason }, "Policy evaluation failed");
    return { authority, sent: false, reason };
  }

  const portfolio = payload.portfolio;
  if (portfolio.stale) {
    // Never alert or emit RECOVERED from stale trader state.
    store.setPolicyState(authority, policy.state, {
      severity: portfolio.severity,
      evaluatedAt,
    });
    return { authority, stale: true, sent: false, reason: "stale data" };
  }

  const severity = severityForPolicy(portfolio, policy.thresholds);
  const result = transition(policy.state, severity, evaluatedAt);
  store.setPolicyState(authority, result.state, {
    severity,
    evaluatedAt,
  });
  if (!result.event) {
    return { authority, severity, sent: false };
  }

  const baseUrl = (dependencies.webBaseUrl ?? webBaseUrl)();
  const recovery = result.event === "RECOVERED";
  const formatted = recovery
    ? formatRecoveryMessage({ portfolio, authority, webBaseUrl: baseUrl })
    : formatAlertMessage({
        portfolio,
        rescue: payload.rescue,
        authority,
        webBaseUrl: baseUrl,
        severity: severity,
      });
  const chatId = store.chatIdFor(authority);
  if (!chatId) {
    logger.warn(
      { authority, event: result.event },
      "Alert generated but no Telegram chat is linked",
    );
    return {
      authority,
      severity,
      event: result.event,
      sent: false,
      reason: "no Telegram chat linked",
    };
  }

  const delivery = await dependencies.telegram.sendMessage(
    chatId,
    formatted.text,
    {
      text: recovery ? "Open dashboard" : "Open rescue",
      url: formatted.deepLink,
    },
  );
  logger.info(
    {
      authority,
      event: result.event,
      severity,
      delivered: delivery.sent,
      reason: delivery.reason,
    },
    "Telegram alert evaluated",
  );
  return {
    authority,
    severity,
    event: result.event,
    sent: delivery.sent,
    reason: delivery.reason,
    delivery,
  };
}

/** Polling watcher. One evaluation at a time, at most 50 wallets per pass. */
export function startWatcher(
  store: KeeperStore,
  dependencies: WatcherDependencies,
  intervalMs = 5_000,
): () => void {
  const logger = dependencies.logger ?? silentLogger;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;

  const tick = async () => {
    if (stopped) return;
    const policies = store.listPolicies().slice(0, 50);
    for (const policy of policies) {
      if (stopped) return;
      try {
        await evaluatePolicy(store, policy, dependencies);
      } catch (error) {
        logger.error(
          {
            authority: policy.authority,
            reason: error instanceof Error ? error.message : "unknown error",
          },
          "Unhandled policy evaluation error",
        );
      }
    }
    if (!stopped) timer = setTimeout(tick, intervalMs);
  };

  timer = setTimeout(tick, 1_000);
  logger.info(
    { intervalMs, policies: store.listPolicies().length },
    "Keeper watcher started",
  );
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    logger.info({}, "Keeper watcher stopped");
  };
}
