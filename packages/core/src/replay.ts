export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}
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
