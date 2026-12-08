import Fastify, { type FastifyInstance, type FastifyReply } from "fastify";
import { PublicKey } from "@solana/web3.js";
import { loadLivePortfolio } from "@lifeline/core/phoenix";
import { transition } from "@lifeline/core/alerts";
import { verifySignedRequest, type SignedRequestBody } from "./auth";
import { severityForPolicy, type PolicyThresholds } from "./evaluate";
import { formatAlertMessage } from "./message";
import { applySyntheticShock, adverseShockSign } from "./simulate-shock";
import type { KeeperStore } from "./store";
import type { TelegramApi } from "./telegram";

export interface AppOptions {
  store: KeeperStore;
  telegram: TelegramApi;
  now?: () => number;
  logger?: boolean;
  rateLimitPerMinute?: number;
  webBaseUrl?: () => string;
  loadPortfolio?: typeof loadLivePortfolio;
}

function validAuthority(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    new PublicKey(value);
    return true;
  } catch {
    return false;
  }
}

function badRequest(reply: FastifyReply, message: string) {
  return reply.code(400).send({ error: message });
}

export function buildApp(options: AppOptions): FastifyInstance {
  const { store, telegram } = options;
  const now = options.now ?? Date.now;
  const webBaseUrl =
    options.webBaseUrl ??
    (() => process.env.WEB_BASE_URL ?? "http://localhost:3000");
  const loadPortfolio = options.loadPortfolio ?? loadLivePortfolio;
  const rateLimit = options.rateLimitPerMinute ?? 120;
  const app = Fastify({ logger: options.logger ?? false });
  const hits = new Map<string, number[]>();

  app.addHook("onRequest", async (request, reply) => {
    if (request.url === "/healthz") return;
    const timestamp = Date.now();
    const recent = (hits.get(request.ip) ?? []).filter(
      (entry) => entry > timestamp - 60_000,
    );
    recent.push(timestamp);
    hits.set(request.ip, recent);
    if (recent.length > rateLimit) {
      return reply.code(429).send({ error: "rate_limited" });
    }
  });

  app.get("/healthz", async () => ({
    ok: true,
    service: "lifeline-keeper",
    telegramEnabled: telegram.enabled,
    policies: store.listPolicies().length,
    linked: store
      .listPolicies()
      .filter((policy) => Boolean(store.chatIdFor(policy.authority))).length,
  }));

  app.post("/policies", async (request, reply) => {
    const body = (request.body ?? {}) as SignedRequestBody & {
      thresholds?: Partial<PolicyThresholds>;
    };
    const checked = verifySignedRequest(body, now());
    if (!checked.ok) return reply.code(401).send({ error: checked.reason });
    store.upsertPolicy(checked.authority, {
      thresholds: body.thresholds,
      now: now(),
    });
    return { ok: true, policy: store.publicPolicy(checked.authority) };
  });

  app.get("/policies/:authority", async (request, reply) => {
    const { authority } = request.params as { authority: string };
    const policy = store.publicPolicy(authority);
    if (!policy) return reply.code(404).send({ error: "policy not found" });
    return policy;
  });

  app.delete("/policies/:authority", async (request, reply) => {
    const { authority } = request.params as { authority: string };
    const checked = verifySignedRequest(
      {
        ...((request.body ?? {}) as SignedRequestBody),
        authority,
      },
      now(),
    );
    if (!checked.ok) return reply.code(401).send({ error: checked.reason });
    if (!store.deletePolicy(checked.authority)) {
      return reply.code(404).send({ error: "policy not found" });
    }
    return { ok: true, deleted: checked.authority };
  });

  app.post("/link/telegram", async (request, reply) => {
    const { authority } = (request.body ?? {}) as { authority?: unknown };
    if (!validAuthority(authority)) {
      return badRequest(reply, "authority must be a valid Solana public key");
    }
    const link = store.issueLink(authority, { now: now() });
    return {
      token: link.token,
      expiresAt: link.expiresAt,
      expiresInSeconds: Math.round((link.expiresAt - now()) / 1_000),
      command: `/start ${link.token}`,
      telegramEnabled: telegram.enabled,
    };
  });

  app.post("/simulate", async (request, reply) => {
    const body = (request.body ?? {}) as {
      authority?: unknown;
      shockPct?: unknown;
      walletUsdc?: unknown;
    };
    if (!validAuthority(body.authority)) {
      return badRequest(reply, "authority must be a valid Solana public key");
    }
    const requestedShock =
      typeof body.shockPct === "number" && Number.isFinite(body.shockPct)
        ? body.shockPct
        : undefined;
    const walletUsdc =
      typeof body.walletUsdc === "number" &&
      Number.isFinite(body.walletUsdc) &&
      body.walletUsdc >= 0
        ? body.walletUsdc
        : 0;

    let payload;
    try {
      payload = await loadPortfolio(body.authority);
    } catch (error) {
      return reply.code(502).send({
        error: error instanceof Error ? error.message : "Phoenix load failed",
      });
    }
    if (payload.account.positions.length === 0) {
      return reply.code(409).send({ error: "account has no open positions" });
    }
    if (payload.account.collateralKind === "spot") {
      return reply.code(409).send({
        error:
          "Synthetic shock simulation requires a USDC-collateral account; spot collateral is not supported by the stress model.",
      });
    }

    const direction = adverseShockSign(payload.account);
    const timestamp = now();
    let result;
    try {
      if (requestedShock !== undefined) {
        result = applySyntheticShock(
          payload.account,
          payload.volatilities,
          requestedShock,
          walletUsdc,
          timestamp,
        );
      } else {
        // Walk a labelled synthetic crash until the real evaluator escalates.
        result = applySyntheticShock(
          payload.account,
          payload.volatilities,
          direction * 10,
          walletUsdc,
          timestamp,
        );
        for (const magnitude of [15, 20, 25, 30, 40, 50, 60, 70, 80]) {
          if (severityForPolicy(result.portfolio) === "CRITICAL") break;
          result = applySyntheticShock(
            payload.account,
            payload.volatilities,
            direction * magnitude,
            walletUsdc,
            timestamp,
          );
        }
      }
    } catch (error) {
      return badRequest(
        reply,
        error instanceof Error ? error.message : "synthetic shock failed",
      );
    }

    const severity = severityForPolicy(result.portfolio);
    const event = transition(
      { severity: "OK", reminders: 0 },
      severity,
      timestamp,
    ).event;
    const formatted = formatAlertMessage({
      portfolio: result.portfolio,
      rescue: result.rescue,
      authority: body.authority,
      webBaseUrl: webBaseUrl(),
      severity,
      simulated: true,
      shockPct: result.shockPct,
    });
    const chatId = store.chatIdFor(body.authority);
    const belowThreshold = severity === "OK";

    let delivery: { sent: boolean; reason?: string } = {
      sent: false,
      reason: "not sent",
    };
    if (belowThreshold) {
      delivery = {
        sent: false,
        reason: "synthetic shock did not cross the WATCH threshold",
      };
    } else if (!chatId) {
      delivery = {
        sent: false,
        reason: "no Telegram chat linked for this authority",
      };
    } else {
      delivery = await telegram.sendMessage(chatId, formatted.text, {
        text: "Open rescue",
        url: formatted.deepLink,
      });
    }

    return {
      simulated: true,
      tag: "[SIMULATED PRICE]",
      authority: body.authority,
      severity,
      event,
      shockPct: result.shockPct,
      healthPct: result.portfolio.healthPct,
      liqProb15m: result.portfolio.liqProb15m,
      sent: delivery.sent,
      reason: delivery.reason,
      telegramEnabled: telegram.enabled,
      telegramLinked: Boolean(chatId),
      message: formatted.text,
      deepLink: formatted.deepLink,
    };
  });

  app.post("/policies/:authority/test-alert", async (request, reply) => {
    const { authority } = request.params as { authority: string };
    const checked = verifySignedRequest(
      {
        ...((request.body ?? {}) as SignedRequestBody),
        authority,
      },
      now(),
    );
    if (!checked.ok) return reply.code(401).send({ error: checked.reason });
    const chatId = store.chatIdFor(checked.authority);
    if (!chatId) {
      return reply.code(409).send({ error: "no Telegram chat linked" });
    }
    let payload;
    try {
      payload = await loadPortfolio(checked.authority);
    } catch (error) {
      return reply.code(502).send({
        error: error instanceof Error ? error.message : "Phoenix load failed",
      });
    }
    const formatted = formatAlertMessage({
      portfolio: payload.portfolio,
      rescue: payload.rescue,
      authority: checked.authority,
      webBaseUrl: webBaseUrl(),
      test: true,
    });
    const delivery = await telegram.sendMessage(chatId, formatted.text, {
      text: "Open rescue",
      url: formatted.deepLink,
    });
    return { ok: delivery.sent, ...delivery };
  });

  app.setErrorHandler((error, _request, reply) => {
    app.log.error({ err: error }, "Keeper request failed");
    reply.code(500).send({ error: "internal_error" });
  });

  return app;
}
