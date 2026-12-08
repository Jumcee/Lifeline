import type { Candle } from "./types";

export const normalCdf = (x: number): number => {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p =
    d *
    t *
    (0.3193815 +
      t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x >= 0 ? 1 - p : p;
};

/** Population standard deviation of consecutive log returns. */
export function logReturnVolatility(prices: number[]): number | null {
  if (prices.length < 3 || prices.some((price) => price <= 0)) return null;
  const returns = prices
    .slice(1)
    .map((price, index) => Math.log(price / prices[index]));
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance =
    returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
    returns.length;
  return Math.sqrt(variance);
}

/**
 * Volatility for the 1-minute horizon. Uses 1m closes when available and falls
 * back to 5m closes scaled by sqrt(5), as specified in BUILD_SPEC §5.3.
 */
export function volatilityFromCandles(
  candles: Candle[],
  timeframeMinutes = 1,
): number | null {
  const closes = candles
    .map((candle) => candle.close)
    .filter((close) => Number.isFinite(close) && close > 0);
  if (closes.length < 3) return null;
  const raw = logReturnVolatility(closes);
  if (raw === null) return null;
  return timeframeMinutes === 1 ? raw : raw / Math.sqrt(timeframeMinutes);
}

/**
 * Driftless Brownian motion barrier-touch probability:
 * P(touch within T) ~= 2 * (1 - Phi(d / (sigma1m * sqrt(T))))
 */
export function liquidationProbability(
  mark: number,
  liq: number | null,
  sigma1m: number | null,
  horizon = 15,
): number | null {
  if (liq === null || sigma1m === null || mark <= 0 || liq <= 0) return null;
  const d = Math.abs(Math.log(liq / mark));
  if (d === 0) return 1;
  const sigma = sigma1m * Math.sqrt(horizon);
  if (sigma === 0) return 0;
  return Math.max(0, Math.min(1, 2 * (1 - normalCdf(d / sigma))));
}
