import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import nacl from "tweetnacl";
import { PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import type {
  AccountInput,
  MarketParams,
  PortfolioHealth,
} from "@lifeline/core";
import { evaluatePortfolio } from "@lifeline/core/health";
import { planRescue } from "@lifeline/core/rescue";
import type { LivePortfolioPayload } from "@lifeline/core/phoenix";
import { transition } from "@lifeline/core/alerts";
import { buildApp } from "../src/app";
import { verifySignedRequest } from "../src/auth";
import { severityForPolicy } from "../src/evaluate";
import { formatAlertMessage, rescueDeepLink } from "../src/message";
import { applySyntheticShock } from "../src/simulate-shock";
import { KeeperStore } from "../src/store";
import { handleTelegramStart, type TelegramApi } from "../src/telegram";
import { evaluatePolicy } from "../src/watcher";

const markets: Record<string, MarketParams> = {
  SOL: {
    symbol: "SOL",
    maintenanceBps: 5_000,
    backstopBps: 2_000,
    highRiskBps: 1_000,
    upnlBps: 10_000,
    cancelOrderBps: 7_500,
    maxLeverage: 10,
  },
};

function account(overrides: Partial<AccountInput> = {}): AccountInput {
  return {
    authority: "TestAuthority111111111111111111111111111111",
    subaccountIndex: 0,
    slot: 1,
    updatedAtMs: Date.now(),
    collateralUsd: 1_000,
    effectiveCollateralUsd: 1_000,
    maintenanceMarginUsd: 500,
    cancelMarginUsd: 750,
    initialMarginUsd: 800,
    unrealizedPnlUsd: 0,
    riskTier: 0,
    collateralKind: "usdc",
    positions: [
      {
        symbol: "SOL",
        side: "long",
        sizeBase: 20,
        entryPrice: 100,
        markPrice: 100,
        maintenanceMarginUsd: 500,
        initialMarginUsd: 800,
        liqPrice: 66.67,
      },
    ],
    markets,
    ...overrides,
  };
}

function wallet() {
  const pair = nacl.sign.keyPair();
  return {
    pair,
    authority: new PublicKey(pair.publicKey).toBase58(),
  };
}

function sign(
  pair: nacl.SignKeyPair,
  authority: string,
  timestamp: number,
  text = "Lifeline policy",
) {
  const message = `${text}\nwallet: ${authority}\ntimestamp: ${timestamp}`;
  return {
    message,
    signature: Buffer.from(
      nacl.sign.detached(new TextEncoder().encode(message), pair.secretKey),
    ).toString("base64"),
  };
}

function fakeTelegram(): TelegramApi & { calls: string[] } {
  const calls: string[] = [];
  return {
    enabled: true,
    calls,
    async sendMessage(_chatId, text) {
      calls.push(text);
      return { sent: true, messageId: calls.length };
    },
    async getUpdates() {
      return { ok: true, updates: [] };
    },
  };
}

function payloadFor(
  input: AccountInput,
  now: number,
  stale = false,
): LivePortfolioPayload {
  const portfolio = evaluatePortfolio(input, {}, now);
  return {
    source: "live",
    fetchedAt: now,
    exchangeStatus: { active: true, runningState: "running", gated: false },
    trader: { authority: input.authority } as LivePortfolioPayload["trader"],
    openPositions: [],
    markets,
    volatilities: {},
    account: input,
    portfolio: { ...portfolio, stale },
    rescue: planRescue(input, {}, 0),
    markPrices: { SOL: 100 },
  };
}

describe("keeper signature verification", () => {
  it("accepts a fresh signature over authority and timestamp", () => {
    const { pair, authority } = wallet();
    const timestamp = 1_700_000_000_000;
    const signed = sign(pair, authority, timestamp);
    const checked = verifySignedRequest(
      { authority, timestamp, ...signed },
      timestamp + 1_000,
    );
    expect(checked.ok).toBe(true);
  });

  it("rejects a signature from a different wallet", () => {
    const first = wallet();
    const second = wallet();
    const timestamp = 1_700_000_000_000;
    const signed = sign(second.pair, second.authority, timestamp);
    const checked = verifySignedRequest(
      { authority: first.authority, timestamp, ...signed },
      timestamp,
    );
    expect(checked.ok).toBe(false);
  });

  it("rejects an expired timestamp", () => {
    const { pair, authority } = wallet();
    const timestamp = 1_700_000_000_000;
    const signed = sign(pair, authority, timestamp);
    const checked = verifySignedRequest(
      { authority, timestamp, ...signed },
      timestamp + 5 * 60_000 + 1,
    );
    expect(checked.ok).toBe(false);
    if (!checked.ok) expect(checked.reason).toContain("older than 5 minutes");
  });

  it("requires the timestamp inside the signed message", () => {
    const { pair, authority } = wallet();
    const timestamp = 1_700_000_000_000;
    const message = `Lifeline policy\nwallet: ${authority}`;
    const signature = Buffer.from(
      nacl.sign.detached(new TextEncoder().encode(message), pair.secretKey),
    ).toString("base64");
    const checked = verifySignedRequest(
      { authority, timestamp, message, signature },
      timestamp,
    );
    expect(checked.ok).toBe(false);
  });
});

describe("keeper store and Telegram linking", () => {
  it("binds a chat with a one-time token and refuses replay", () => {
    const directory = mkdtempSync(join(tmpdir(), "lifeline-keeper-"));
    try {
      const store = new KeeperStore(join(directory, "store.json"));
      const { authority } = wallet();
      const { token } = store.issueLink(authority, { now: 1_000 });
      const reply = handleTelegramStart(
        store,
        `/start ${token}`,
        "chat-1",
        2_000,
      );
      expect(reply).toContain("linked");
      expect(store.chatIdFor(authority)).toBe("chat-1");

      const replay = handleTelegramStart(
        store,
        `/start ${token}`,
        "chat-2",
        3_000,
      );
      expect(replay).toContain("Unknown link token");
      expect(store.chatIdFor(authority)).toBe("chat-1");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("persists alert state so a restart does not repeat an escalation", async () => {
    const directory = mkdtempSync(join(tmpdir(), "lifeline-keeper-"));
    try {
      const path = join(directory, "store.json");
      const { authority } = wallet();
      const store = new KeeperStore(path);
      store.upsertPolicy(authority, { now: 1_000 });
      const { token } = store.issueLink(authority, { now: 1_000 });
      store.consumeLink(token, "chat-1", 1_500);
      const telegram = fakeTelegram();
      const risky = account({
        updatedAtMs: 10_000,
        riskTier: 2,
        effectiveCollateralUsd: 600,
        maintenanceMarginUsd: 400,
      });
      const loader = async () => payloadFor(risky, 10_000);
      const policy = store.getPolicy(authority);
      if (!policy) throw new Error("policy missing");

      const first = await evaluatePolicy(store, policy, {
        telegram,
        loadPortfolio: loader,
        now: () => 10_000,
      });
      expect(first.event).toBe("ESCALATED");
      expect(first.sent).toBe(true);
      expect(telegram.calls).toHaveLength(1);
      expect(telegram.calls[0]).toContain("CRITICAL");

      const reloaded = KeeperStore.open(path);
      const reloadedPolicy = reloaded.getPolicy(authority);
      if (!reloadedPolicy) throw new Error("persisted policy missing");
      expect(reloadedPolicy.state.severity).toBe("CRITICAL");

      const second = await evaluatePolicy(reloaded, reloadedPolicy, {
        telegram,
        loadPortfolio: loader,
        now: () => 10_010,
      });
      expect(second.event).toBeUndefined();
      expect(telegram.calls).toHaveLength(1);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("suppresses recovery when the snapshot is stale", async () => {
    const directory = mkdtempSync(join(tmpdir(), "lifeline-keeper-"));
    try {
      const store = new KeeperStore(join(directory, "store.json"));
      const { authority } = wallet();
      store.upsertPolicy(authority, { now: 1_000 });
      const escalated = transition(
        { severity: "OK", reminders: 0 },
        "CRITICAL",
        2_000,
      );
      store.setPolicyState(authority, escalated.state);
      const policy = store.getPolicy(authority);
      if (!policy) throw new Error("policy missing");
      const telegram = fakeTelegram();
      const stale = payloadFor(account({ updatedAtMs: 10_000 }), 10_000, true);
      const outcome = await evaluatePolicy(store, policy, {
        telegram,
        loadPortfolio: async () => stale,
        now: () => 10_000,
      });
      expect(outcome.stale).toBe(true);
      expect(outcome.event).toBeUndefined();
      expect(telegram.calls).toHaveLength(0);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("keeper severity, messages and synthetic shocks", () => {
  it("applies policy thresholds in the documented order", () => {
    const portfolio = evaluatePortfolio(account(), {}, 10_000);
    expect(severityForPolicy(portfolio)).toBe("OK");
    expect(
      severityForPolicy({ ...portfolio, liqProb15m: 0.4 } as PortfolioHealth, {
        criticalProb: 0.35,
        warningProb: 0.15,
        watchProb: 0.05,
        criticalDistancePct: 0.05,
        warningDistancePct: 0.1,
        watchDistancePct: 0.2,
        warningHealthPct: 0.2,
        watchHealthPct: 0.35,
      }),
    ).toBe("CRITICAL");
  });

  it("labels simulated messages and includes a rescue deep link", () => {
    const input = account();
    const shocked = applySyntheticShock(input, {}, -40, 0, 10_000);
    const { text, deepLink } = formatAlertMessage({
      portfolio: shocked.portfolio,
      rescue: shocked.rescue,
      authority: input.authority,
      webBaseUrl: "https://lifeline.example",
      simulated: true,
      shockPct: -40,
    });
    expect(text).toContain("[SIMULATED PRICE]");
    expect(text).toContain("Synthetic shock");
    expect(deepLink).toContain("https://lifeline.example/rescue?");
    expect(deepLink).toContain(encodeURIComponent(input.authority));
    expect(text).toContain("Open rescue");
    const expected = rescueDeepLink(
      input.authority,
      "https://lifeline.example",
      shocked.rescue,
    );
    expect(deepLink).toBe(expected);
  });

  it("runs a synthetic shock through the real evaluator and rescue solver", () => {
    const shocked = applySyntheticShock(account(), {}, -40, 0, 10_000);
    expect(shocked.shockPct).toBe(-40);
    expect(shocked.portfolio.riskTier).toBeGreaterThanOrEqual(3);
    expect(shocked.portfolio.severity).toBe("CRITICAL");
    expect(shocked.portfolio.healthPct).toBeLessThan(0.35);
    expect(shocked.rescue.options.length).toBe(2);
  });
});

describe("keeper HTTP API", () => {
  it("requires a valid signature, links Telegram and delivers a labelled simulation", async () => {
    const directory = mkdtempSync(join(tmpdir(), "lifeline-keeper-"));
    try {
      const store = new KeeperStore(join(directory, "store.json"));
      const telegram = fakeTelegram();
      const { pair, authority } = wallet();
      const timestamp = 1_700_000_000_000;
      const now = () => timestamp;
      const app = buildApp({
        store,
        telegram,
        now,
        rateLimitPerMinute: 1_000,
        loadPortfolio: async () => payloadFor(account(), timestamp),
      });
      try {
        const unsigned = await app.inject({
          method: "POST",
          url: "/policies",
          payload: { authority },
        });
        expect(unsigned.statusCode).toBe(401);

        const signed = sign(pair, authority, timestamp);
        const created = await app.inject({
          method: "POST",
          url: "/policies",
          payload: { authority, timestamp, ...signed },
        });
        expect(created.statusCode).toBe(200);

        const link = await app.inject({
          method: "POST",
          url: "/link/telegram",
          payload: { authority },
        });
        expect(link.statusCode).toBe(200);
        const token = (link.json() as { token: string }).token;
        expect(
          handleTelegramStart(store, `/start ${token}`, "chat-9", timestamp),
        ).toContain("linked");

        const simulated = await app.inject({
          method: "POST",
          url: "/simulate",
          payload: { authority },
        });
        expect(simulated.statusCode).toBe(200);
        const body = simulated.json() as {
          simulated: boolean;
          tag: string;
          sent: boolean;
          severity: string;
          message: string;
        };
        expect(body.simulated).toBe(true);
        expect(body.tag).toBe("[SIMULATED PRICE]");
        expect(body.severity).toBe("CRITICAL");
        expect(body.sent).toBe(true);
        expect(body.message).toContain("[SIMULATED PRICE]");
        expect(telegram.calls).toHaveLength(1);

        store.unlinkTelegram(authority);
        const unlinked = await app.inject({
          method: "POST",
          url: "/simulate",
          payload: { authority },
        });
        const unlinkedBody = unlinked.json() as {
          sent: boolean;
          reason: string;
          message: string;
        };
        expect(unlinkedBody.sent).toBe(false);
        expect(unlinkedBody.reason).toContain("no Telegram chat linked");
        expect(unlinkedBody.message).toContain("[SIMULATED PRICE]");
        expect(telegram.calls).toHaveLength(1);
      } finally {
        await app.close();
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
