import type { AccountInput, PortfolioHealth, RescuePlan } from "@lifeline/core";
import { evaluatePortfolio } from "@lifeline/core/health";
import { planRescue } from "@lifeline/core/rescue";
import { revalueAccount } from "@lifeline/core/stress";

export interface SyntheticShockResult {
  account: AccountInput;
  portfolio: PortfolioHealth;
  rescue: RescuePlan;
  shockPct: number;
}

/**
 * Apply a clearly-labelled synthetic mark move to a real account snapshot, then
 * run the same Phoenix-margin revaluation, health evaluator and rescue solver
 * used by the dashboard. No price is written back to Phoenix.
 */
export function applySyntheticShock(
  account: AccountInput,
  volatilities: Record<string, number | null>,
  shockPct: number,
  walletUsdc = 0,
  now = Date.now(),
): SyntheticShockResult {
  if (account.collateralKind === "spot") {
    throw new Error(
      "Synthetic shock simulation requires a USDC-collateral account.",
    );
  }
  if (!Number.isFinite(shockPct) || shockPct <= -95 || shockPct > 500) {
    throw new Error("shockPct must be between -95 and 500");
  }
  const ratio = 1 + shockPct / 100;
  const marks: Record<string, number> = {};
  for (const position of account.positions) {
    marks[position.symbol] = position.markPrice * ratio;
  }
  const revalued = revalueAccount(account, marks);
  const synthetic: AccountInput = {
    ...account,
    updatedAtMs: now,
    effectiveCollateralUsd: revalued.effectiveCollateralUsd,
    maintenanceMarginUsd: revalued.maintenanceMarginUsd,
    initialMarginUsd: revalued.initialMarginUsd,
    cancelMarginUsd: revalued.cancelMarginUsd,
    unrealizedPnlUsd: revalued.unrealizedPnlUsd,
    riskTier: revalued.riskTier,
    positions: account.positions.map((position) => ({
      ...position,
      markPrice: position.markPrice * ratio,
      maintenanceMarginUsd: position.maintenanceMarginUsd * ratio,
      initialMarginUsd: position.initialMarginUsd * ratio,
    })),
  };
  return {
    account: synthetic,
    portfolio: evaluatePortfolio(synthetic, volatilities, now),
    rescue: planRescue(synthetic, volatilities, walletUsdc),
    shockPct,
  };
}

/** Shocks move against the largest position, matching a demo crash scenario. */
export function adverseShockSign(account: AccountInput): 1 | -1 {
  const primary = [...account.positions].sort(
    (left, right) =>
      Math.abs(right.sizeBase * right.markPrice) -
      Math.abs(left.sizeBase * left.markPrice),
  )[0];
  return primary?.side === "short" ? 1 : -1;
}
