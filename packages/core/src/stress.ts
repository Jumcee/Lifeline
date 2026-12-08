import { clamp, riskTierFromNumber } from "./health";
import { liquidationProbability } from "./probability";
import type {
  AccountInput,
  PositionHealth,
  PositionInput,
  RiskTier,
  StressResult,
} from "./types";

interface RevaluedPosition {
  position: PositionInput;
  markPrice: number;
  positionValueUsd: number;
  upnlUsd: number;
  maintenanceUsd: number;
  initialUsd: number;
  cancelUsd: number;
  backstopUsd: number;
  highRiskUsd: number;
}

export interface RevaluedAccount {
  effectiveCollateralUsd: number;
  maintenanceMarginUsd: number;
  initialMarginUsd: number;
  cancelMarginUsd: number;
  backstopMarginUsd: number;
  highRiskMarginUsd: number;
  unrealizedPnlUsd: number;
  positions: RevaluedPosition[];
  riskTier: RiskTier;
}

const signOf = (side: "long" | "short"): number => (side === "long" ? 1 : -1);

export function marksOf(input: AccountInput): Record<string, number> {
  const marks: Record<string, number> = {};
  for (const position of input.positions)
    marks[position.symbol] = position.markPrice;
  return marks;
}

/**
 * Recompute effective collateral and margin requirements for a set of marks
 * using Phoenix's published risk factors. This is the same linear margin model
 * Phoenix applies to positions: position value and margin scale with the mark,
 * and unrealized PnL is credited at the configured upnl risk factor.
 */
export function revalueAccount(
  input: AccountInput,
  marks: Record<string, number>,
): RevaluedAccount {
  let effective = input.collateralUsd;
  let maintenance = 0;
  let initial = 0;
  let cancel = 0;
  let backstop = 0;
  let highRisk = 0;
  let unrealized = 0;
  const positions: RevaluedPosition[] = [];

  for (const position of input.positions) {
    const mark = marks[position.symbol] ?? position.markPrice;
    const sign = signOf(position.side);
    const value = sign * position.sizeBase * mark;
    const absValue = Math.abs(value);
    const market = input.markets[position.symbol];
    const upnl = (mark - position.entryPrice) * position.sizeBase * sign;
    const upnlFactor = (market?.upnlBps ?? 10_000) / 10_000;
    const maintenanceBps = market?.maintenanceBps ?? 5_000;
    const backstopBps = market?.backstopBps ?? 2_000;
    const highRiskBps = market?.highRiskBps ?? 1_000;
    const cancelBps = market?.cancelOrderBps ?? 7_500;
    // Phoenix reports authoritative per-position initial and maintenance margin.
    // Preserve those live ratios while the mark moves; they already include the
    // leverage tier for the position's size.
    const liveAbsValue = Math.abs(position.sizeBase * position.markPrice);
    const maxLeverage = market?.maxLeverage ?? 1;
    const maintenanceRatio =
      liveAbsValue > 0 && position.maintenanceMarginUsd > 0
        ? position.maintenanceMarginUsd / liveAbsValue
        : maintenanceBps / 10_000 / Math.max(1, maxLeverage);
    const initialRatio =
      liveAbsValue > 0 && position.initialMarginUsd > 0
        ? position.initialMarginUsd / liveAbsValue
        : 1 / Math.max(1, maxLeverage);

    const positionMaintenance = absValue * maintenanceRatio;
    const positionInitial = absValue * initialRatio;
    const positionCancel =
      positionMaintenance * (cancelBps / Math.max(1, maintenanceBps));
    const positionBackstop =
      positionMaintenance * (backstopBps / Math.max(1, maintenanceBps));
    const positionHighRisk =
      positionMaintenance * (highRiskBps / Math.max(1, maintenanceBps));

    effective += upnl * upnlFactor;
    unrealized += upnl;
    maintenance += positionMaintenance;
    initial += positionInitial;
    cancel += positionCancel;
    backstop += positionBackstop;
    highRisk += positionHighRisk;

    positions.push({
      position,
      markPrice: mark,
      positionValueUsd: value,
      upnlUsd: upnl,
      maintenanceUsd: positionMaintenance,
      initialUsd: positionInitial,
      cancelUsd: positionCancel,
      backstopUsd: positionBackstop,
      highRiskUsd: positionHighRisk,
    });
  }

  let riskTier: RiskTier = 0;
  if (effective < highRisk && highRisk > 0) riskTier = 5;
  else if (effective < backstop && backstop > 0) riskTier = 4;
  else if (effective < maintenance) riskTier = 3;
  else if (effective <= cancel) riskTier = 2;
  else if (effective <= initial) riskTier = 1;

  return {
    effectiveCollateralUsd: effective,
    maintenanceMarginUsd: maintenance,
    initialMarginUsd: initial,
    cancelMarginUsd: cancel,
    backstopMarginUsd: backstop,
    highRiskMarginUsd: highRisk,
    unrealizedPnlUsd: unrealized,
    positions,
    riskTier,
  };
}

function primaryPosition(
  input: AccountInput,
  symbol?: string,
): PositionInput | null {
  const candidates = symbol
    ? input.positions.filter((position) => position.symbol === symbol)
    : input.positions;
  if (!candidates.length) return null;
  return [...candidates].sort(
    (left, right) =>
      Math.abs(right.sizeBase * right.markPrice) -
      Math.abs(left.sizeBase * left.markPrice),
  )[0];
}

/**
 * Binary-search the mark price of one symbol at which the account first becomes
 * liquidatable, holding every other position at its current mark. This mirrors
 * Phoenix's documented cache-backed liquidation estimate (search on mark price
 * until the risk tier crosses into liquidatable).
 */
export function findAccountLiquidationPrice(
  input: AccountInput,
  symbol?: string,
): number | null {
  const primary = primaryPosition(input, symbol);
  if (!primary) return null;
  const marks = marksOf(input);
  const crosses = (price: number): boolean => {
    const shocked = revalueAccount(input, {
      ...marks,
      [primary.symbol]: price,
    });
    return shocked.riskTier >= 3;
  };

  if (crosses(primary.markPrice)) return primary.markPrice;

  if (primary.side === "long") {
    let safe = primary.markPrice;
    let bad = Math.max(primary.markPrice / 1_000_000, Number.EPSILON);
    if (!crosses(bad)) return null;
    for (let i = 0; i < 60; i += 1) {
      const mid = (safe + bad) / 2;
      if (crosses(mid)) bad = mid;
      else safe = mid;
    }
    return bad;
  }

  let safe = primary.markPrice;
  let bad = primary.markPrice * 2;
  for (let i = 0; i < 20 && !crosses(bad); i += 1) {
    safe = bad;
    bad *= 2;
  }
  if (!crosses(bad)) return null;
  for (let i = 0; i < 60; i += 1) {
    const mid = (safe + bad) / 2;
    if (crosses(mid)) bad = mid;
    else safe = mid;
  }
  return bad;
}

export function stressPortfolio(
  input: AccountInput,
  shockPct: number,
  symbol: string | "ALL" = "ALL",
  volatilities: Record<string, number | null> = {},
): StressResult {
  const primary = primaryPosition(input, symbol === "ALL" ? undefined : symbol);
  const targetSymbol = symbol === "ALL" ? primary?.symbol : symbol;
  const shockedMark = primary ? primary.markPrice * (1 + shockPct / 100) : 0;

  if (input.collateralKind === "spot") {
    return {
      symbol: targetSymbol ?? symbol,
      shockPct,
      markPrice: primary?.markPrice ?? 0,
      shockedMarkPrice: shockedMark,
      newLiqPrice: primary?.liqPrice ?? null,
      newLiqDistancePct: null,
      newProb: null,
      newHealthPct: 0,
      newBufferUsd: 0,
      newEffectiveCollateralUsd: 0,
      newMaintenanceMarginUsd: 0,
      riskTier: input.riskTier as RiskTier,
      wouldLiquidate: false,
      disabledReason:
        "Stress test supports USDC-collateral accounts. This account holds spot collateral, so Phoenix's liquidation price is shown instead.",
    };
  }

  const marks = marksOf(input);
  for (const position of input.positions) {
    if (symbol === "ALL" || position.symbol === targetSymbol) {
      marks[position.symbol] = position.markPrice * (1 + shockPct / 100);
    }
  }
  const revalued = revalueAccount(input, marks);
  const newLiqPrice = findAccountLiquidationPrice(input, targetSymbol);
  const markNow = targetSymbol ? marks[targetSymbol] : 0;
  const newDistance =
    newLiqPrice && markNow > 0
      ? Math.abs(markNow - newLiqPrice) / markNow
      : null;
  const sigma = targetSymbol ? (volatilities[targetSymbol] ?? null) : null;
  const newProb =
    targetSymbol && markNow > 0
      ? liquidationProbability(markNow, newLiqPrice, sigma)
      : null;
  const crossed =
    newLiqPrice !== null &&
    primary !== null &&
    (primary.side === "long" ? markNow <= newLiqPrice : markNow >= newLiqPrice);
  const wouldLiquidate = revalued.riskTier >= 3 || crossed;
  const buffer =
    revalued.effectiveCollateralUsd - revalued.maintenanceMarginUsd;
  const health =
    revalued.effectiveCollateralUsd > 0
      ? clamp(buffer / revalued.effectiveCollateralUsd)
      : 0;

  return {
    symbol: targetSymbol ?? symbol,
    shockPct,
    markPrice: primary?.markPrice ?? 0,
    shockedMarkPrice: shockedMark,
    newLiqPrice,
    newLiqDistancePct: newDistance,
    newProb,
    newHealthPct: health,
    newBufferUsd: buffer,
    newEffectiveCollateralUsd: revalued.effectiveCollateralUsd,
    newMaintenanceMarginUsd: revalued.maintenanceMarginUsd,
    riskTier: riskTierFromNumber(revalued.riskTier),
    wouldLiquidate,
  };
}

/** Legacy single-position helper retained for the original public API. */
export function stress(
  health: PositionHealth,
  shockPct: number,
): {
  markPrice: number;
  newLiqDistancePct: number | null;
  wouldLiquidate: boolean;
  riskTier: RiskTier;
  healthPct: number;
  bufferUsd: number;
} {
  const mark = health.markPrice * (1 + shockPct / 100);
  const distance =
    health.liqPrice && health.liqPrice > 0
      ? Math.abs(mark - health.liqPrice) / mark
      : null;
  const wouldLiquidate =
    health.liqPrice !== null &&
    (health.side === "long"
      ? mark <= health.liqPrice
      : mark >= health.liqPrice);
  return {
    markPrice: mark,
    newLiqDistancePct: distance,
    wouldLiquidate,
    riskTier: wouldLiquidate ? 3 : health.riskTier,
    healthPct: wouldLiquidate ? 0 : health.healthPct,
    bufferUsd: wouldLiquidate
      ? Math.min(0, health.bufferUsd)
      : health.bufferUsd,
  };
}
