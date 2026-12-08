import { evaluatePortfolio } from "./health";
import { volatilityFromCandles } from "./probability";
import { planRescue } from "./rescue";
import type {
  AccountInput,
  Candle,
  MarketParams,
  PositionInput,
  Severity,
} from "./types";

export function largestFifteenMinuteDrop(candles: Candle[]) {
  let best: { start: Candle; end: Candle; drop: number } | null = null;
  for (let i = 0; i < candles.length; i++) {
    for (
      let j = i + 1;
      j < candles.length && candles[j].time - candles[i].time <= 900000;
      j++
    ) {
      const drop = (candles[j].low - candles[i].high) / candles[i].high;
      if (!best || drop < best.drop)
        best = { start: candles[i], end: candles[j], drop };
    }
  }
  return best;
}

const REPLAY_MARKETS: Record<string, MarketParams> = {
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

export interface ReplayPositionConfig {
  symbol: string;
  side: "long" | "short";
  entryPrice: number;
  notionalUsd: number;
  /** Initial-margin leverage, e.g. 10 for a 10× position. */
  leverage: number;
  /** Phoenix maintenance margin as a fraction of initial margin. */
  maintenanceRatio?: number;
}

export interface ReplayOptions {
  walletUsdc?: number;
  rescueAtSeverity?: Exclude<Severity, "OK">;
}

export interface ReplayPoint {
  time: number;
  close: number;
  worstPrice: number;
  equityUsd: number;
  maintenanceUsd: number;
  healthPct: number;
  severity: Severity;
  liquidated: boolean;
  rescued: boolean;
}

export interface ReplayResult {
  label: "SIMULATED POSITION · REAL PRICES";
  symbol: string;
  window: { start: number; end: number; candleCount: number };
  position: {
    side: "long" | "short";
    entryPrice: number;
    notionalUsd: number;
    leverage: number;
    collateralUsd: number;
  };
  drop: {
    percent: number;
    start: number;
    end: number;
    high: number;
    low: number;
  } | null;
  firstAlert: ReplayPoint | null;
  liquidation: ReplayPoint | null;
  leadTimeMinutes: number | null;
  rescue: {
    appliedAt: number;
    trigger: Severity;
    kind: "add_collateral" | "reduce";
    amountUsdc?: number;
    closeFraction?: number;
    saved: boolean;
    finalHealthPct: number;
    note: string;
  } | null;
  headline: string;
  path: ReplayPoint[];
}

const signOf = (side: "long" | "short"): number => (side === "long" ? 1 : -1);

function simulatedAccount(
  config: ReplayPositionConfig,
  price: number,
  collateralUsd: number,
  sizeFactor = 1,
  now = config.entryPrice,
): AccountInput {
  const sizeBase = (config.notionalUsd / config.entryPrice) * sizeFactor;
  const maintenanceRatio = config.maintenanceRatio ?? 0.5;
  const initialMargin = (sizeBase * price) / config.leverage;
  const maintenance = initialMargin * maintenanceRatio;
  const unrealized =
    signOf(config.side) * (price - config.entryPrice) * sizeBase;
  const position: PositionInput = {
    symbol: config.symbol,
    side: config.side,
    sizeBase,
    entryPrice: config.entryPrice,
    markPrice: price,
    maintenanceMarginUsd: maintenance,
    initialMarginUsd: initialMargin,
    liqPrice: null,
  };
  const market = REPLAY_MARKETS[config.symbol] ?? {
    ...REPLAY_MARKETS.SOL,
    symbol: config.symbol,
  };
  return {
    authority: "replay",
    subaccountIndex: 0,
    slot: 0,
    updatedAtMs: now,
    collateralUsd,
    effectiveCollateralUsd: collateralUsd + unrealized,
    maintenanceMarginUsd: maintenance,
    cancelMarginUsd: maintenance,
    initialMarginUsd: initialMargin,
    unrealizedPnlUsd: unrealized,
    riskTier: 0,
    collateralKind: "usdc",
    positions: [position],
    markets: { [config.symbol]: market },
  };
}

function pointFor(
  config: ReplayPositionConfig,
  candle: Candle,
  collateralUsd: number,
  sizeFactor: number,
  rescued: boolean,
): ReplayPoint {
  const worstPrice = config.side === "long" ? candle.low : candle.high;
  const account = simulatedAccount(
    config,
    worstPrice,
    collateralUsd,
    sizeFactor,
    candle.time,
  );
  const liquidated =
    account.effectiveCollateralUsd <= account.maintenanceMarginUsd;
  const health = evaluatePortfolio(
    { ...account, riskTier: liquidated ? 3 : 0 },
    {},
    candle.time,
  );
  return {
    time: candle.time,
    close: candle.close,
    worstPrice,
    equityUsd: account.effectiveCollateralUsd,
    maintenanceUsd: account.maintenanceMarginUsd,
    healthPct: health.healthPct,
    severity: health.severity,
    liquidated,
    rescued,
  };
}

const severityRank: Record<Severity, number> = {
  OK: 0,
  WATCH: 1,
  WARNING: 2,
  CRITICAL: 3,
};

function firstAtOrAbove(points: ReplayPoint[], severity: Severity) {
  return (
    points.find(
      (point) => severityRank[point.severity] >= severityRank[severity],
    ) ?? null
  );
}

/**
 * Replays a clearly-labelled simulated position through real Phoenix candles
 * using the same portfolio health, severity, alert and rescue code as live mode.
 */
export function replayPosition(
  candles: Candle[],
  config: ReplayPositionConfig,
  options: ReplayOptions = {},
): ReplayResult {
  const ordered = [...candles].sort((left, right) => left.time - right.time);
  if (ordered.length < 2) {
    throw new Error("Replay needs at least two candles.");
  }
  const walletUsdc = options.walletUsdc ?? 5_000;
  const rescueAt = options.rescueAtSeverity ?? "WARNING";
  const collateralUsd = config.notionalUsd / config.leverage;

  const path = ordered.map((candle) =>
    pointFor(config, candle, collateralUsd, 1, false),
  );
  const liquidation = path.find((point) => point.liquidated) ?? null;
  const firstAlert =
    path.find(
      (point) =>
        !point.liquidated && severityRank[point.severity] >= severityRank.WATCH,
    ) ?? null;

  const drop = largestFifteenMinuteDrop(ordered);
  const volatilities = {
    [config.symbol]: volatilityFromCandles(ordered, 1),
  };

  let rescue: ReplayResult["rescue"] = null;
  if (firstAlert) {
    const triggerIndex = path.indexOf(firstAlert);
    const triggerCandle = ordered[triggerIndex];
    const current = simulatedAccount(
      config,
      triggerCandle.close,
      collateralUsd,
      1,
      triggerCandle.time,
    );
    const plan = planRescue(current, volatilities, walletUsdc);
    const add = plan.options.find(
      (option) => option.kind === "add_collateral" && option.feasible,
    );
    const reduce = plan.options.find(
      (option) => option.kind === "reduce" && option.feasible,
    );
    const useAdd = plan.recommended === "add_collateral" ? add : undefined;
    const useReduce =
      plan.recommended === "reduce" ? reduce : useAdd ? undefined : reduce;

    let nextCollateral = collateralUsd;
    let nextSizeFactor = 1;
    let kind: "add_collateral" | "reduce" = "add_collateral";
    let amountUsdc: number | undefined;
    let closeFraction: number | undefined;
    let note = "";

    if (useAdd && typeof useAdd.amountUsdc === "number") {
      kind = "add_collateral";
      amountUsdc = useAdd.amountUsdc;
      nextCollateral = collateralUsd + useAdd.amountUsdc;
      note = `Added ${useAdd.amountUsdc.toFixed(2)} USDC at the first ${firstAlert.severity} alert.`;
    } else if (useReduce && typeof useReduce.closeFraction === "number") {
      kind = "reduce";
      closeFraction = useReduce.closeFraction;
      nextSizeFactor = 1 - useReduce.closeFraction;
      const closed =
        (config.notionalUsd / config.entryPrice) * useReduce.closeFraction;
      const realized =
        signOf(config.side) *
        (triggerCandle.close - config.entryPrice) *
        closed;
      nextCollateral = collateralUsd + realized;
      note = `Closed ${(useReduce.closeFraction * 100).toFixed(1)}% at the first ${firstAlert.severity} alert.`;
    } else {
      note =
        "The rescue solver could not find a feasible action inside the wallet cap.";
    }

    const applied = useAdd || useReduce;
    if (applied) {
      const rescuedPath = [
        ...path.slice(0, triggerIndex + 1),
        ...ordered
          .slice(triggerIndex + 1)
          .map((candle) =>
            pointFor(config, candle, nextCollateral, nextSizeFactor, true),
          ),
      ];
      const saved = !rescuedPath.some((point) => point.liquidated);
      rescue = {
        appliedAt: firstAlert.time,
        trigger: firstAlert.severity,
        kind,
        amountUsdc,
        closeFraction,
        saved,
        finalHealthPct: rescuedPath[rescuedPath.length - 1]?.healthPct ?? 0,
        note,
      };
    } else {
      rescue = {
        appliedAt: firstAlert.time,
        trigger: firstAlert.severity,
        kind: "add_collateral",
        saved: false,
        finalHealthPct: 0,
        note,
      };
    }
  }

  const liquidationPoint = liquidation;
  const leadTimeMinutes =
    liquidationPoint && firstAlert
      ? Math.max(0, (liquidationPoint.time - firstAlert.time) / (60 * 1_000))
      : null;

  const dropPct = drop ? Math.abs(drop.drop) * 100 : 0;
  const time = (value: number): string =>
    new Date(value).toISOString().slice(11, 16);

  let headline: string;
  if (liquidationPoint) {
    headline = `${config.symbol} fell ${dropPct.toFixed(2)}% in 15 minutes. The simulated ${config.leverage}× ${config.side} was liquidated at ${time(liquidationPoint.time)} UTC.`;
    if (firstAlert) {
      headline += ` The first ${firstAlert.severity} alert fired ${leadTimeMinutes?.toFixed(0)} minutes earlier; the recommended rescue would have ${rescue?.saved ? "survived" : "still failed"}.`;
    } else {
      headline +=
        " No alert preceded liquidation in this minute-resolution replay.";
    }
  } else {
    headline = `${config.symbol} fell ${dropPct.toFixed(2)}% in 15 minutes. The simulated ${config.leverage}× ${config.side} survived the window without liquidation.`;
  }

  return {
    label: "SIMULATED POSITION · REAL PRICES",
    symbol: config.symbol,
    window: {
      start: ordered[0].time,
      end: ordered[ordered.length - 1].time,
      candleCount: ordered.length,
    },
    position: {
      side: config.side,
      entryPrice: config.entryPrice,
      notionalUsd: config.notionalUsd,
      leverage: config.leverage,
      collateralUsd,
    },
    drop: drop
      ? {
          percent: drop.drop,
          start: drop.start.time,
          end: drop.end.time,
          high: drop.start.high,
          low: drop.end.low,
        }
      : null,
    firstAlert,
    liquidation: liquidationPoint,
    leadTimeMinutes,
    rescue,
    headline,
    path,
  };
}
