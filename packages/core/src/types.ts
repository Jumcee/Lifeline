export type Severity = "OK" | "WATCH" | "WARNING" | "CRITICAL";

export type RiskTier = 0 | 1 | 2 | 3 | 4 | 5;

export type CollateralKind = "usdc" | "spot";

export type Side = "long" | "short";

/** Human-readable account-level health, computed from live Phoenix margin values. */
export interface PositionHealth {
  authority: string;
  subaccountIndex: number;
  symbol: string;
  side: Side;
  sizeBase: number;
  entryPrice?: number;
  markPrice: number;
  liqPrice: number | null;
  distanceToLiqPct: number | null;
  effectiveCollateralUsd: number;
  maintenanceMarginUsd: number;
  bufferUsd: number;
  healthPct: number;
  riskTier: RiskTier;
  liqProb15m: number | null;
  severity: Severity;
  collateralKind: CollateralKind;
  computedAtSlot: number;
  computedAtMs: number;
  stale: boolean;
}

/** Legacy single-position input kept for the pure health helpers. */
export interface RiskSnapshot {
  collateral: number;
  maintenance: number;
  mark: number;
  liqPrice: number | null;
  riskTier: number;
  symbol: string;
  side: Side;
  size: number;
  updatedAtMs: number;
  slot: number;
}

export interface MarketParams {
  symbol: string;
  maintenanceBps: number;
  backstopBps: number;
  highRiskBps: number;
  upnlBps: number;
  cancelOrderBps: number;
  maxLeverage: number;
}

export interface PositionInput {
  symbol: string;
  side: Side;
  /** Absolute size in base units. */
  sizeBase: number;
  entryPrice: number;
  markPrice: number;
  /** Phoenix-provided maintenance margin at the current mark, in USD. */
  maintenanceMarginUsd: number;
  /** Phoenix-provided initial margin at the current mark, in USD. */
  initialMarginUsd: number;
  /** Phoenix-provided liquidation price, or null when the position cannot be liquidated. */
  liqPrice: number | null;
}

export interface AccountInput {
  authority: string;
  subaccountIndex: number;
  slot: number;
  updatedAtMs: number;
  /** Quote (USDC) collateral before unrealized PnL. */
  collateralUsd: number;
  effectiveCollateralUsd: number;
  maintenanceMarginUsd: number;
  cancelMarginUsd: number;
  initialMarginUsd: number;
  unrealizedPnlUsd: number;
  riskTier: number;
  collateralKind: CollateralKind;
  positions: PositionInput[];
  markets: Record<string, MarketParams>;
}

export interface PortfolioHealth {
  authority: string;
  subaccountIndex: number;
  slot: number;
  updatedAtMs: number;
  stale: boolean;
  effectiveCollateralUsd: number;
  maintenanceMarginUsd: number;
  initialMarginUsd: number;
  unrealizedPnlUsd: number;
  bufferUsd: number;
  healthPct: number;
  riskTier: RiskTier;
  riskTierLabel: string;
  severity: Severity;
  collateralKind: CollateralKind;
  liqProb15m: number | null;
  distanceToLiqPct: number | null;
  positions: PositionHealth[];
}

export interface StressResult {
  symbol: string;
  shockPct: number;
  markPrice: number;
  /** Price of the shocked symbol after the shock. */
  shockedMarkPrice: number;
  newLiqPrice: number | null;
  newLiqDistancePct: number | null;
  newProb: number | null;
  newHealthPct: number;
  newBufferUsd: number;
  newEffectiveCollateralUsd: number;
  newMaintenanceMarginUsd: number;
  riskTier: RiskTier;
  wouldLiquidate: boolean;
  disabledReason?: string;
}

export interface RescueTarget {
  maxLiqProb15m: number;
  minDistancePct: number;
  minHealthPct: number;
}

export interface RescueOption {
  kind: "add_collateral" | "reduce";
  /** USDC to deposit (Option A). */
  amountUsdc?: number;
  /** Fraction of the primary position to close (Option B). */
  closeFraction?: number;
  /** Base units to close (Option B). */
  baseUnits?: number;
  newLiqPrice: number | null;
  newDistancePct: number | null;
  newProb: number | null;
  newHealthPct: number;
  feasible: boolean;
  reason?: string;
}

export interface RescuePlan {
  symbol: string;
  currentLiqPrice: number | null;
  currentDistancePct: number | null;
  currentProb: number | null;
  currentHealthPct: number;
  target: RescueTarget;
  options: RescueOption[];
  recommended: "add_collateral" | "reduce" | "none";
}

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  markOpen?: number;
  markHigh?: number;
  markLow?: number;
  markClose?: number;
  volume?: number;
}
