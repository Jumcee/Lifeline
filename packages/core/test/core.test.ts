import { describe, expect, it } from "vitest";
import {
  normalCdf,
  liquidationProbability,
  logReturnVolatility,
} from "../src/probability";
import { evaluateHealth, evaluatePortfolio, severityFor } from "../src/health";
import { transition, type AlertState } from "../src/alerts";
import {
  stress,
  stressPortfolio,
  findAccountLiquidationPrice,
} from "../src/stress";
import { planRescue } from "../src/rescue";
import { toWeb3Instruction } from "../src/rescue-tx";
import { largestFifteenMinuteDrop, replayPosition } from "../src/replay";
import { findLiquidationPrice } from "../src/liquidation";
import type { AccountInput, MarketParams, PositionInput } from "../src/types";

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

function position(overrides: Partial<PositionInput> = {}): PositionInput {
  return {
    symbol: "SOL",
    side: "long",
    sizeBase: 20,
    entryPrice: 100,
    markPrice: 100,
    maintenanceMarginUsd: 500,
    initialMarginUsd: 800,
    liqPrice: 66.67,
    ...overrides,
  };
}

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
    positions: [position()],
    markets,
    ...overrides,
  };
}

describe("probability", () => {
  it("matches known normal CDF values", () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 4);
    expect(normalCdf(1)).toBeCloseTo(0.8413, 3);
    expect(normalCdf(2)).toBeCloseTo(0.9772, 3);
  });

  it("matches barrier-touch reference values", () => {
    const d = Math.abs(Math.log(90 / 100));
    const oneSigma = liquidationProbability(100, 90, d / Math.sqrt(15));
    expect(oneSigma).toBeCloseTo(0.317, 2);

    const twoSigma = liquidationProbability(100, 90, d / (2 * Math.sqrt(15)));
    expect(twoSigma).toBeCloseTo(0.046, 2);
  });

  it("handles zero distance, zero volatility and invalid inputs", () => {
    expect(liquidationProbability(100, 100, 0.01)).toBe(1);
    expect(liquidationProbability(100, 90, 0)).toBe(0);
    expect(liquidationProbability(0, 90, 0.01)).toBeNull();
    expect(liquidationProbability(100, null, 0.01)).toBeNull();
    expect(liquidationProbability(100, 90, null)).toBeNull();
  });

  it("computes log-return volatility and rejects bad series", () => {
    expect(logReturnVolatility([100])).toBeNull();
    expect(logReturnVolatility([100, 0, 100])).toBeNull();
    const constant = logReturnVolatility([100, 100, 100]);
    expect(constant).toBeCloseTo(0, 10);
    expect(logReturnVolatility([100, 110, 121])).not.toBeNull();
  });
});

describe("health and severity", () => {
  it("applies every severity boundary", () => {
    expect(severityFor(2, null, 1, 1)).toBe("CRITICAL");
    expect(severityFor(0, 0.35, 1, 1)).toBe("CRITICAL");
    expect(severityFor(0, null, 0.05, 1)).toBe("CRITICAL");
    expect(severityFor(0, 0.15, 1, 1)).toBe("WARNING");
    expect(severityFor(0, null, 0.1, 1)).toBe("WARNING");
    expect(severityFor(0, null, 1, 0.2)).toBe("WARNING");
    expect(severityFor(0, 0.05, 1, 1)).toBe("WATCH");
    expect(severityFor(0, null, 0.2, 1)).toBe("WATCH");
    expect(severityFor(0, null, 1, 0.35)).toBe("WATCH");
    expect(severityFor(0, 0.01, 0.9, 0.9)).toBe("OK");
  });

  it("clamps health at zero collateral and handles an empty account", () => {
    const empty = evaluatePortfolio(
      account({
        effectiveCollateralUsd: 0,
        maintenanceMarginUsd: 0,
        positions: [],
        riskTier: 0,
      }),
      {},
    );
    expect(empty.healthPct).toBe(0);
    expect(empty.positions).toHaveLength(0);
    expect(empty.severity).toBe("OK");
    expect(empty.liqProb15m).toBeNull();

    const noCollateral = evaluatePortfolio(
      account({ effectiveCollateralUsd: 0, maintenanceMarginUsd: 500 }),
      { SOL: 0.01 },
    );
    expect(noCollateral.healthPct).toBe(0);
    expect(noCollateral.bufferUsd).toBe(-500);
    expect(noCollateral.severity).toBe("WARNING");
  });

  it("marks data stale after 15 seconds", () => {
    const fresh = evaluatePortfolio(account(), {});
    expect(fresh.stale).toBe(false);
    const stale = evaluatePortfolio(
      account({ updatedAtMs: Date.now() - 16_000 }),
      {},
    );
    expect(stale.stale).toBe(true);
  });

  it("keeps the legacy single-position helper working", () => {
    const health = evaluateHealth(
      {
        collateral: 0,
        maintenance: 4,
        mark: 100,
        liqPrice: 50,
        riskTier: 0,
        symbol: "SOL",
        side: "long",
        size: 1,
        updatedAtMs: Date.now(),
        slot: 1,
      },
      "x",
      null,
    );
    expect(health.healthPct).toBe(0);
    expect(health.severity).toBe("WARNING");
  });
});

describe("stress", () => {
  it("a zero shock equals the live account values", () => {
    const input = account();
    const live = evaluatePortfolio(input, { SOL: 0.01 });
    const zero = stressPortfolio(input, 0, "SOL", { SOL: 0.01 });
    expect(zero.newEffectiveCollateralUsd).toBeCloseTo(
      live.effectiveCollateralUsd,
      6,
    );
    expect(zero.newMaintenanceMarginUsd).toBeCloseTo(
      live.maintenanceMarginUsd,
      6,
    );
    expect(zero.newHealthPct).toBeCloseTo(live.healthPct, 6);
    expect(zero.wouldLiquidate).toBe(false);
  });

  it("recomputes health monotonically for a long", () => {
    const input = account();
    const five = stressPortfolio(input, -5, "SOL");
    const twenty = stressPortfolio(input, -20, "SOL");
    const forty = stressPortfolio(input, -40, "SOL");
    expect(five.newHealthPct).toBeGreaterThan(twenty.newHealthPct);
    expect(twenty.newHealthPct).toBeGreaterThan(forty.newHealthPct);
    expect(forty.wouldLiquidate).toBe(true);
  });

  it("finds the account liquidation price by binary search", () => {
    const liq = findAccountLiquidationPrice(account(), "SOL");
    expect(liq).not.toBeNull();
    expect(liq!).toBeCloseTo(66.67, 1);
  });

  it("disables stress for spot collateral accounts", () => {
    const result = stressPortfolio(
      account({ collateralKind: "spot" }),
      -10,
      "SOL",
    );
    expect(result.disabledReason).toContain("spot collateral");
    expect(result.wouldLiquidate).toBe(false);
  });

  it("keeps the legacy helper zero-shock mark stable", () => {
    const health = evaluateHealth(
      {
        collateral: 100,
        maintenance: 10,
        mark: 100,
        liqPrice: 50,
        riskTier: 0,
        symbol: "SOL",
        side: "long",
        size: 1,
        updatedAtMs: Date.now(),
        slot: 1,
      },
      "x",
      0,
    );
    expect(stress(health, 0).markPrice).toBe(100);
  });
});

describe("rescue planner", () => {
  const unhealthy = account({
    collateralUsd: 1_000,
    effectiveCollateralUsd: 1_000,
    maintenanceMarginUsd: 1_500,
    initialMarginUsd: 2_400,
    positions: [
      position({
        sizeBase: 60,
        maintenanceMarginUsd: 1_500,
        initialMarginUsd: 2_400,
      }),
    ],
    riskTier: 3,
  });

  it("returns both options and meets the target for add collateral", () => {
    const plan = planRescue(unhealthy, { SOL: 0.01 }, 5_000);
    expect(plan.options).toHaveLength(2);
    const add = plan.options.find((option) => option.kind === "add_collateral");
    const reduce = plan.options.find((option) => option.kind === "reduce");
    expect(add?.feasible).toBe(true);
    expect(reduce?.feasible).toBe(true);
    expect(add?.amountUsdc).toBeGreaterThan(0);
    expect(add?.newHealthPct).toBeGreaterThanOrEqual(plan.target.minHealthPct);
    expect(add?.newDistancePct ?? 1).toBeGreaterThanOrEqual(
      plan.target.minDistancePct,
    );
    expect(reduce?.closeFraction).toBeGreaterThan(0);
    expect(reduce!.closeFraction!).toBeLessThan(1);
  });

  it("recommends a reduction when the wallet cannot fund option A", () => {
    const plan = planRescue(unhealthy, { SOL: 0.01 }, 10);
    expect(plan.recommended).toBe("reduce");
    expect(
      plan.options.find((option) => option.kind === "add_collateral")?.feasible,
    ).toBe(false);
  });

  it("is monotonic: more collateral is never worse", () => {
    const small = planRescue(unhealthy, { SOL: 0.01 }, 2_000);
    const large = planRescue(unhealthy, { SOL: 0.01 }, 10_000);
    const smallAdd = small.options.find(
      (option) => option.kind === "add_collateral",
    );
    const largeAdd = large.options.find(
      (option) => option.kind === "add_collateral",
    );
    expect(smallAdd?.feasible).toBe(true);
    expect(largeAdd?.feasible).toBe(true);
    expect(largeAdd!.amountUsdc!).toBeLessThanOrEqual(smallAdd!.amountUsdc!);
  });

  it("marks an already-safe account with no action", () => {
    const plan = planRescue(account(), { SOL: 0.01 }, 0);
    expect(plan.recommended).toBe("none");
    expect(plan.options.every((option) => option.feasible)).toBe(true);
  });
});

describe("alerts", () => {
  const initial: AlertState = { severity: "OK", reminders: 0 };

  it("escalates immediately", () => {
    const result = transition(initial, "CRITICAL", 1_000);
    expect(result.event).toBe("ESCALATED");
    expect(result.state.severity).toBe("CRITICAL");
  });

  it("requires 60 seconds before recovering", () => {
    const escalated = transition(initial, "CRITICAL", 1_000);
    const first = transition(escalated.state, "WATCH", 2_000);
    expect(first.event).toBeUndefined();
    const tooSoon = transition(first.state, "WATCH", 61_999);
    expect(tooSoon.event).toBeUndefined();
    const recovered = transition(first.state, "WATCH", 62_000);
    expect(recovered.event).toBe("RECOVERED");
  });

  it("sends WARNING reminders every 10 minutes", () => {
    const warned = transition(initial, "WARNING", 1_000);
    const early = transition(warned.state, "WARNING", 2_000);
    expect(early.event).toBeUndefined();
    const reminder = transition(warned.state, "WARNING", 601_000);
    expect(reminder.event).toBe("REMINDER");
  });

  it("caps CRITICAL reminders at five", () => {
    let state: AlertState = transition(initial, "CRITICAL", 0).state;
    let reminders = 0;
    for (let index = 1; index <= 6; index += 1) {
      const result = transition(state, "CRITICAL", index * 180_000);
      if (result.event === "REMINDER") reminders += 1;
      state = result.state;
    }
    expect(reminders).toBe(5);
  });

  it("does not remind while OK", () => {
    const result = transition(
      { severity: "OK", reminders: 0 },
      "OK",
      10_000_000,
    );
    expect(result.event).toBeUndefined();
  });
});

describe("replay and liquidation search", () => {
  const time = Date.UTC(2026, 0, 1);
  const candles = [
    { time, open: 100, high: 100, low: 99, close: 99 },
    { time: time + 300_000, open: 99, high: 99, low: 98, close: 98 },
    { time: time + 900_000, open: 98, high: 98, low: 90, close: 91 },
    { time: time + 1_200_000, open: 91, high: 92, low: 91, close: 92 },
  ];

  it("finds the largest 15 minute drop deterministically", () => {
    const first = largestFifteenMinuteDrop(candles);
    const second = largestFifteenMinuteDrop(candles);
    expect(first).toEqual(second);
    expect(first?.drop).toBeCloseTo(-0.1, 6);
    expect(first?.start.time).toBe(time);
    expect(first?.end.time).toBe(time + 900_000);
  });

  it("binary-searches a monotonic liquidation boundary", () => {
    const liq = findLiquidationPrice(100, (price) => price < 50);
    expect(liq).not.toBeNull();
    expect(liq!).toBeCloseTo(50, 4);
  });
});

describe("rescue transaction instruction conversion", () => {
  it("maps @solana/kit bitflag roles onto web3.js signer/writable flags", () => {
    const instruction = toWeb3Instruction({
      programAddress: "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih",
      accounts: [
        {
          address: "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih",
          role: 0,
        },
        {
          address: "GdxfTLSsdSY37G6fZoYtdGDSfgFnbT2EmRpuePZxWShS",
          role: 1,
        },
        {
          address: "TEY5zgBjT247DQ5n9EiHrLmHW6TZmxRFRqLqGf4FQNQ",
          role: 2,
        },
        {
          address: "J7cQBzPGC68ePJj2NCS6uQdg5t9yLmQp4zvNmsCZNbrH",
          role: 3,
        },
      ],
      data: Uint8Array.from([7, 8, 9]),
    });

    expect(instruction.keys.map((key) => key.isSigner)).toEqual([
      false,
      false,
      true,
      true,
    ]);
    expect(instruction.keys.map((key) => key.isWritable)).toEqual([
      false,
      true,
      false,
      true,
    ]);
    expect(Array.from(instruction.data)).toEqual([7, 8, 9]);
    expect(instruction.programId.toBase58()).toBe(
      "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih",
    );
  });

  it("rejects an instruction without a program address", () => {
    expect(() =>
      toWeb3Instruction({
        programAddress: "",
        accounts: [],
        data: new Uint8Array(),
      }),
    ).toThrow(/program address/);
  });
});

describe("historical position replay", () => {
  const minute = 60_000;
  const start = Date.UTC(2026, 11, 4, 22, 30);
  const crash = [100, 99, 97, 94, 95].map((price, index) => ({
    time: start + index * minute,
    open: price,
    high: price,
    low: price,
    close: price,
  }));
  const config = {
    symbol: "SOL",
    side: "long" as const,
    entryPrice: 100,
    notionalUsd: 8_000,
    leverage: 10,
  };

  it("liquidates the simulated position and reports alert lead time", () => {
    const result = replayPosition(crash, config);
    expect(result.liquidation?.time).toBe(start + 3 * minute);
    expect(result.firstAlert?.time).toBe(start + 2 * minute);
    expect(result.firstAlert?.severity).toBe("WATCH");
    expect(result.leadTimeMinutes).toBe(1);
    expect(result.drop?.percent).toBeCloseTo(-0.06, 6);
    expect(result.headline).toContain("liquidated");
  });

  it("is deterministic and survives a shallow window", () => {
    const shallow = [100, 99.5, 99, 99.5].map((price, index) => ({
      time: start + index * minute,
      open: price,
      high: price,
      low: price,
      close: price,
    }));
    const first = replayPosition(shallow, config);
    const second = replayPosition(shallow, config);
    expect(first.liquidation).toBeNull();
    expect(first.headline).toContain("survived");
    expect(first.path).toEqual(second.path);
    expect(first.firstAlert?.time).toBeUndefined();
  });
});
