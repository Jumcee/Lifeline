import { loadLivePortfolio } from "./phoenix";

const authority = process.argv[2];
if (!authority) {
  console.error("Usage: pnpm probe <Phoenix authority>");
  process.exit(1);
}

try {
  const payload = await loadLivePortfolio(authority);
  const summary = {
    authority,
    source: payload.source,
    slot: payload.trader.slot,
    exchange: payload.exchangeStatus,
    riskTier: payload.portfolio.riskTier,
    riskTierLabel: payload.portfolio.riskTierLabel,
    severity: payload.portfolio.severity,
    healthPct: payload.portfolio.healthPct,
    effectiveCollateralUsd: payload.portfolio.effectiveCollateralUsd,
    maintenanceMarginUsd: payload.portfolio.maintenanceMarginUsd,
    bufferUsd: payload.portfolio.bufferUsd,
    liqProb15m: payload.portfolio.liqProb15m,
    distanceToLiqPct: payload.portfolio.distanceToLiqPct,
    positions: payload.portfolio.positions.slice(0, 10).map((position) => ({
      symbol: position.symbol,
      side: position.side,
      sizeBase: position.sizeBase,
      markPrice: position.markPrice,
      liqPrice: position.liqPrice,
      distanceToLiqPct: position.distanceToLiqPct,
      liqProb15m: position.liqProb15m,
      severity: position.severity,
    })),
    rescue: payload.rescue,
  };
  console.log(JSON.stringify(summary, null, 2));
} catch (cause) {
  console.error(cause instanceof Error ? cause.message : cause);
  process.exit(1);
}
