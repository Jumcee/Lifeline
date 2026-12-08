import type { PortfolioHealth, Severity } from "@lifeline/core";

export interface PolicyThresholds {
  criticalProb: number;
  warningProb: number;
  watchProb: number;
  criticalDistancePct: number;
  warningDistancePct: number;
  watchDistancePct: number;
  warningHealthPct: number;
  watchHealthPct: number;
}

export const DEFAULT_THRESHOLDS: PolicyThresholds = {
  criticalProb: 0.35,
  warningProb: 0.15,
  watchProb: 0.05,
  criticalDistancePct: 0.05,
  warningDistancePct: 0.1,
  watchDistancePct: 0.2,
  warningHealthPct: 0.2,
  watchHealthPct: 0.35,
};

function fraction(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.max(0, Math.min(1, value));
}

/** Normalise user-supplied thresholds and keep the documented defaults. */
export function normalizeThresholds(
  value: Partial<PolicyThresholds> | undefined,
): PolicyThresholds {
  const result = { ...DEFAULT_THRESHOLDS };
  if (!value || typeof value !== "object") return result;
  for (const key of Object.keys(result) as Array<keyof PolicyThresholds>) {
    const parsed = fraction(value[key]);
    if (parsed !== undefined) result[key] = parsed;
  }
  return result;
}

/**
 * Apply the same severity rules as the web dashboard, but with the policy's
 * configurable cutoffs. The risk tier always wins because Phoenix reports it.
 */
export function severityForPolicy(
  portfolio: PortfolioHealth,
  thresholds: PolicyThresholds = DEFAULT_THRESHOLDS,
): Severity {
  const prob = portfolio.liqProb15m ?? 0;
  const distance = portfolio.distanceToLiqPct ?? Infinity;
  if (
    portfolio.riskTier >= 2 ||
    prob >= thresholds.criticalProb ||
    distance <= thresholds.criticalDistancePct
  ) {
    return "CRITICAL";
  }
  if (
    prob >= thresholds.warningProb ||
    distance <= thresholds.warningDistancePct ||
    portfolio.healthPct <= thresholds.warningHealthPct
  ) {
    return "WARNING";
  }
  if (
    prob >= thresholds.watchProb ||
    distance <= thresholds.watchDistancePct ||
    portfolio.healthPct <= thresholds.watchHealthPct
  ) {
    return "WATCH";
  }
  return "OK";
}
