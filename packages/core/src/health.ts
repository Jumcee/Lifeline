import type {
  AccountInput,
  PositionHealth,
  PortfolioHealth,
  RiskSnapshot,
  RiskTier,
  Severity,
} from "./types";

export const clamp = (value: number, min = 0, max = 1): number =>
  Math.max(min, Math.min(max, value));

const RISK_TIER_LABELS: Record<RiskTier, string> = {
  0: "Safe",
  1: "At risk",
  2: "Orders may be cancelled",
  3: "Liquidatable",
  4: "Backstop liquidatable",
  5: "High risk / ADL eligible",
};

export function riskTierFromNumber(value: number): RiskTier {
  return Math.max(0, Math.min(5, Math.trunc(value))) as RiskTier;
}

export function riskTierFromString(value: string | undefined): RiskTier {
  switch ((value ?? "").toLowerCase()) {
    case "safe":
    case "healthy":
      return 0;
    case "atrisk":
    case "at_risk":
      return 1;
    case "cancellable":
      return 2;
    case "liquidatable":
      return 3;
    case "backstofliquidatable":
    case "backstop_liquidatable":
    case "backstopped":
      return 4;
    case "highrisk":
    case "high_risk":
      return 5;
    default:
      return 0;
  }
}

export function riskTierLabel(tier: RiskTier): string {
  return RISK_TIER_LABELS[tier];
}

export function severityFor(
  riskTier: number,
  prob: number | null,
  distance: number | null,
  health: number,
): Severity {
  if (riskTier >= 2 || (prob ?? 0) >= 0.35 || (distance ?? Infinity) <= 0.05) {
    return "CRITICAL";
  }
  if ((prob ?? 0) >= 0.15 || (distance ?? Infinity) <= 0.1 || health <= 0.2) {
    return "WARNING";
  }
  if ((prob ?? 0) >= 0.05 || (distance ?? Infinity) <= 0.2 || health <= 0.35) {
    return "WATCH";
  }
  return "OK";
}

/** Legacy helper used by the single-position probe and unit tests. */
export function evaluateHealth(
  snapshot: RiskSnapshot,
  authority: string,
  prob: number | null,
  collateralKind: "usdc" | "spot" = "usdc",
  now = Date.now(),
): PositionHealth {
  const buffer = snapshot.collateral - snapshot.maintenance;
  const health =
    snapshot.collateral > 0 ? clamp(buffer / snapshot.collateral) : 0;
  const distance =
    snapshot.liqPrice && snapshot.mark
      ? Math.abs(snapshot.mark - snapshot.liqPrice) / snapshot.mark
      : null;
  const stale = now - snapshot.updatedAtMs > 15_000;
  return {
    authority,
    subaccountIndex: 0,
    symbol: snapshot.symbol,
    side: snapshot.side,
    sizeBase: snapshot.size,
    markPrice: snapshot.mark,
    liqPrice: snapshot.liqPrice,
    distanceToLiqPct: distance,
    effectiveCollateralUsd: snapshot.collateral,
    maintenanceMarginUsd: snapshot.maintenance,
    bufferUsd: buffer,
    healthPct: health,
    riskTier: riskTierFromNumber(snapshot.riskTier),
    liqProb15m: prob,
    severity: severityFor(snapshot.riskTier, prob, distance, health),
    collateralKind,
    computedAtSlot: snapshot.slot,
    computedAtMs: snapshot.updatedAtMs,
    stale,
  };
}

/**
 * Account-level health from Phoenix's own effective collateral and maintenance
 * margin values. Per-position liquidation prices and prices come from the
 * Phoenix trader-state / positions endpoints. No number is synthesized.
 */
export function evaluatePortfolio(
  input: AccountInput,
  volatilities: Record<string, number | null>,
  now = Date.now(),
): PortfolioHealth {
  const buffer = input.effectiveCollateralUsd - input.maintenanceMarginUsd;
  const health =
    input.effectiveCollateralUsd > 0
      ? clamp(buffer / input.effectiveCollateralUsd)
      : 0;
  const riskTier = riskTierFromNumber(input.riskTier);
  const stale = now - input.updatedAtMs > 15_000;

  const positions: PositionHealth[] = input.positions.map((position) => {
    const distance =
      position.liqPrice && position.liqPrice > 0 && position.markPrice > 0
        ? Math.abs(position.markPrice - position.liqPrice) / position.markPrice
        : null;
    const prob =
      position.liqPrice && position.liqPrice > 0
        ? probabilityFor(
            position.markPrice,
            position.liqPrice,
            volatilities[position.symbol] ?? null,
          )
        : null;
    return {
      authority: input.authority,
      subaccountIndex: input.subaccountIndex,
      symbol: position.symbol,
      side: position.side,
      sizeBase: position.sizeBase,
      entryPrice: position.entryPrice,
      markPrice: position.markPrice,
      liqPrice: position.liqPrice,
      distanceToLiqPct: distance,
      effectiveCollateralUsd: input.effectiveCollateralUsd,
      maintenanceMarginUsd: position.maintenanceMarginUsd,
      bufferUsd: input.effectiveCollateralUsd - input.maintenanceMarginUsd,
      healthPct: health,
      riskTier,
      liqProb15m: prob,
      severity: severityFor(riskTier, prob, distance, health),
      collateralKind: input.collateralKind,
      computedAtSlot: input.slot,
      computedAtMs: input.updatedAtMs,
      stale,
    };
  });

  const worstProb = worst(positions.map((position) => position.liqProb15m));
  const worstDistance = bestDistance(
    positions.map((position) => position.distanceToLiqPct),
  );

  return {
    authority: input.authority,
    subaccountIndex: input.subaccountIndex,
    slot: input.slot,
    updatedAtMs: input.updatedAtMs,
    stale,
    effectiveCollateralUsd: input.effectiveCollateralUsd,
    maintenanceMarginUsd: input.maintenanceMarginUsd,
    initialMarginUsd: input.initialMarginUsd,
    unrealizedPnlUsd: input.unrealizedPnlUsd,
    bufferUsd: buffer,
    healthPct: health,
    riskTier,
    riskTierLabel: riskTierLabel(riskTier),
    severity:
      positions.length === 0
        ? "OK"
        : severityFor(riskTier, worstProb, worstDistance, health),
    collateralKind: input.collateralKind,
    liqProb15m: worstProb,
    distanceToLiqPct: worstDistance,
    positions,
  };
}

/** Small dependency-free bridge so health.ts does not import the whole probability module. */
function probabilityFor(
  mark: number,
  liq: number,
  sigma1m: number | null,
): number | null {
  if (sigma1m === null || sigma1m <= 0 || mark <= 0 || liq <= 0) return null;
  const d = Math.abs(Math.log(liq / mark));
  if (d === 0) return 1;
  const z = d / (sigma1m * Math.sqrt(15));
  return Math.max(0, Math.min(1, 2 * (1 - normalCdf(z))));
}

function normalCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p =
    d *
    t *
    (0.3193815 +
      t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x >= 0 ? 1 - p : p;
}

function worst(values: Array<number | null>): number | null {
  const finite = values.filter((value): value is number => value !== null);
  return finite.length ? Math.max(...finite) : null;
}

function bestDistance(values: Array<number | null>): number | null {
  const finite = values.filter((value): value is number => value !== null);
  return finite.length ? Math.min(...finite) : null;
}
