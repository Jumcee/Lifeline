import { clamp } from "./health";
import { liquidationProbability } from "./probability";
import { findAccountLiquidationPrice, marksOf, revalueAccount } from "./stress";
import type {
  AccountInput,
  PositionInput,
  RescueOption,
  RescuePlan,
  RescueTarget,
} from "./types";

export const DEFAULT_RESCUE_TARGET: RescueTarget = {
  maxLiqProb15m: 0.05,
  minDistancePct: 0.25,
  minHealthPct: 0.35,
};

const signOf = (side: "long" | "short"): number => (side === "long" ? 1 : -1);

function primaryPosition(input: AccountInput): PositionInput | null {
  if (!input.positions.length) return null;
  return [...input.positions].sort(
    (left, right) =>
      Math.abs(right.sizeBase * right.markPrice) -
      Math.abs(left.sizeBase * left.markPrice),
  )[0];
}

interface SafetySnapshot {
  liqPrice: number | null;
  distancePct: number | null;
  prob: number | null;
  healthPct: number;
  meetsTarget: boolean;
}

function safetySnapshot(
  input: AccountInput,
  symbol: string,
  volatilities: Record<string, number | null>,
  target: RescueTarget,
): SafetySnapshot {
  const revalued = revalueAccount(input, marksOf(input));
  const buffer =
    revalued.effectiveCollateralUsd - revalued.maintenanceMarginUsd;
  const healthPct =
    revalued.effectiveCollateralUsd > 0
      ? clamp(buffer / revalued.effectiveCollateralUsd)
      : 0;
  const mark = marksOf(input)[symbol] ?? 0;
  const liqPrice = findAccountLiquidationPrice(input, symbol);
  const distancePct =
    liqPrice !== null && mark > 0 ? Math.abs(mark - liqPrice) / mark : null;
  const prob =
    liqPrice !== null && mark > 0
      ? liquidationProbability(mark, liqPrice, volatilities[symbol] ?? null)
      : null;

  const distanceOk =
    distancePct === null || distancePct >= target.minDistancePct;
  const probOk = prob === null || prob <= target.maxLiqProb15m;
  const healthOk = healthPct >= target.minHealthPct;

  return {
    liqPrice,
    distancePct,
    prob,
    healthPct,
    meetsTarget: distanceOk && probOk && healthOk,
  };
}

function withCollateral(input: AccountInput, amountUsdc: number): AccountInput {
  return {
    ...input,
    collateralUsd: input.collateralUsd + amountUsdc,
    effectiveCollateralUsd: input.effectiveCollateralUsd + amountUsdc,
  };
}

function withReducedPosition(
  input: AccountInput,
  symbol: string,
  closeFraction: number,
): AccountInput {
  const positions = input.positions.map((position) => {
    if (position.symbol !== symbol) return position;
    const closed = position.sizeBase * closeFraction;
    const realized =
      signOf(position.side) *
      (position.markPrice - position.entryPrice) *
      closed;
    return {
      ...position,
      sizeBase: position.sizeBase * (1 - closeFraction),
      maintenanceMarginUsd: position.maintenanceMarginUsd * (1 - closeFraction),
      initialMarginUsd: position.initialMarginUsd * (1 - closeFraction),
      __realized: realized,
    } as PositionInput & { __realized: number };
  });
  const realized = positions.reduce(
    (sum, position) =>
      sum +
      ((position as PositionInput & { __realized?: number }).__realized ?? 0),
    0,
  );
  return {
    ...input,
    collateralUsd: input.collateralUsd + realized,
    effectiveCollateralUsd: input.effectiveCollateralUsd + realized,
    positions: positions.map(({ ...position }) => {
      delete (position as { __realized?: number }).__realized;
      return position as PositionInput;
    }),
  };
}

/** Minimal USDC top-up that restores the configured safety target. */
function solveAddCollateral(
  input: AccountInput,
  symbol: string,
  volatilities: Record<string, number | null>,
  target: RescueTarget,
  walletUsdc: number,
): { amount: number; snapshot: SafetySnapshot } | null {
  if (walletUsdc <= 0) return null;
  if (
    safetySnapshot(
      withCollateral(input, walletUsdc),
      symbol,
      volatilities,
      target,
    ).meetsTarget === false
  ) {
    return null;
  }
  let low = 0;
  let high = walletUsdc;
  for (let i = 0; i < 60; i += 1) {
    const mid = (low + high) / 2;
    if (
      safetySnapshot(withCollateral(input, mid), symbol, volatilities, target)
        .meetsTarget
    ) {
      high = mid;
    } else {
      low = mid;
    }
  }
  const amount = Math.ceil(high * 1_000_000) / 1_000_000;
  return {
    amount,
    snapshot: safetySnapshot(
      withCollateral(input, amount),
      symbol,
      volatilities,
      target,
    ),
  };
}

/** Minimal fraction of the primary position to close to restore safety. */
function solveReduce(
  input: AccountInput,
  symbol: string,
  volatilities: Record<string, number | null>,
  target: RescueTarget,
): { fraction: number; snapshot: SafetySnapshot } | null {
  if (
    safetySnapshot(
      withReducedPosition(input, symbol, 1),
      symbol,
      volatilities,
      target,
    ).meetsTarget === false
  ) {
    return null;
  }
  let low = 0;
  let high = 1;
  for (let i = 0; i < 60; i += 1) {
    const mid = (low + high) / 2;
    if (
      safetySnapshot(
        withReducedPosition(input, symbol, mid),
        symbol,
        volatilities,
        target,
      ).meetsTarget
    ) {
      high = mid;
    } else {
      low = mid;
    }
  }
  const fraction = Math.ceil(high * 10_000) / 10_000;
  return {
    fraction,
    snapshot: safetySnapshot(
      withReducedPosition(input, symbol, fraction),
      symbol,
      volatilities,
      target,
    ),
  };
}

export function planRescue(
  input: AccountInput,
  volatilities: Record<string, number | null>,
  walletUsdc: number,
  target: RescueTarget = DEFAULT_RESCUE_TARGET,
): RescuePlan {
  const primary = primaryPosition(input);
  if (!primary) {
    return {
      symbol: "",
      currentLiqPrice: null,
      currentDistancePct: null,
      currentProb: null,
      currentHealthPct: 0,
      target,
      options: [],
      recommended: "none",
    };
  }

  const current = safetySnapshot(input, primary.symbol, volatilities, target);
  if (current.meetsTarget) {
    const base: Omit<RescueOption, "kind"> = {
      newLiqPrice: current.liqPrice,
      newDistancePct: current.distancePct,
      newProb: current.prob,
      newHealthPct: current.healthPct,
      feasible: true,
      reason: "Already inside the configured safety target.",
    };
    return {
      symbol: primary.symbol,
      currentLiqPrice: current.liqPrice,
      currentDistancePct: current.distancePct,
      currentProb: current.prob,
      currentHealthPct: current.healthPct,
      target,
      options: [
        { kind: "add_collateral", amountUsdc: 0, ...base },
        { kind: "reduce", closeFraction: 0, baseUnits: 0, ...base },
      ],
      recommended: "none",
    };
  }

  const added = solveAddCollateral(
    input,
    primary.symbol,
    volatilities,
    target,
    walletUsdc,
  );
  const reduced = solveReduce(input, primary.symbol, volatilities, target);

  const options: RescueOption[] = [];

  if (added) {
    options.push({
      kind: "add_collateral",
      amountUsdc: added.amount,
      newLiqPrice: added.snapshot.liqPrice,
      newDistancePct: added.snapshot.distancePct,
      newProb: added.snapshot.prob,
      newHealthPct: added.snapshot.healthPct,
      feasible: true,
    });
  } else {
    options.push({
      kind: "add_collateral",
      newLiqPrice: current.liqPrice,
      newDistancePct: current.distancePct,
      newProb: current.prob,
      newHealthPct: current.healthPct,
      feasible: false,
      reason:
        walletUsdc > 0
          ? "The available wallet balance is not enough to reach the target."
          : "No USDC wallet balance supplied.",
    });
  }

  if (reduced) {
    options.push({
      kind: "reduce",
      closeFraction: reduced.fraction,
      baseUnits: primary.sizeBase * reduced.fraction,
      newLiqPrice: reduced.snapshot.liqPrice,
      newDistancePct: reduced.snapshot.distancePct,
      newProb: reduced.snapshot.prob,
      newHealthPct: reduced.snapshot.healthPct,
      feasible: true,
    });
  } else {
    options.push({
      kind: "reduce",
      closeFraction: 1,
      baseUnits: primary.sizeBase,
      newLiqPrice: current.liqPrice,
      newDistancePct: current.distancePct,
      newProb: current.prob,
      newHealthPct: current.healthPct,
      feasible: false,
      reason: "Closing the full position still does not meet the target.",
    });
  }

  const addOption = options.find((option) => option.kind === "add_collateral");
  const reduceOption = options.find((option) => option.kind === "reduce");
  const recommended: RescuePlan["recommended"] =
    addOption?.feasible === true
      ? "add_collateral"
      : reduceOption?.feasible === true
        ? "reduce"
        : "none";

  return {
    symbol: primary.symbol,
    currentLiqPrice: current.liqPrice,
    currentDistancePct: current.distancePct,
    currentProb: current.prob,
    currentHealthPct: current.healthPct,
    target,
    options,
    recommended,
  };
}
