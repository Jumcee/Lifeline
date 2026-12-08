/** Generic monotonic binary search; Phoenix adapter supplies authoritative margin tier. */
export function findLiquidationPrice(
  mark: number,
  isLiquidatable: (price: number) => boolean,
): number | null {
  if (mark <= 0) return null;
  let safe = mark,
    bad = mark;
  if (isLiquidatable(mark)) {
    for (let i = 0; i < 40; i++) {
      bad /= 2;
      if (!isLiquidatable(bad)) {
        safe = bad;
        break;
      }
      if (i === 39) return 0;
    }
  } else {
    for (let i = 0; i < 40; i++) {
      bad /= 2;
      if (isLiquidatable(bad)) break;
      if (i === 39) return null;
    }
  }
  for (let i = 0; i < 60; i++) {
    const mid = (safe + bad) / 2;
    if (isLiquidatable(mid)) bad = mid;
    else safe = mid;
  }
  return (safe + bad) / 2;
}
