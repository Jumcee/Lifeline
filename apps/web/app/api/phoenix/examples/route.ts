import { NextResponse } from "next/server";
import { getOpenPositions, getTraderState } from "@lifeline/core/phoenix";
import { EXAMPLE_ACCOUNTS } from "../../../../lib/examples";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(): Promise<NextResponse> {
  const examples = await Promise.all(
    EXAMPLE_ACCOUNTS.map(async (example) => {
      try {
        const [trader, positions] = await Promise.all([
          getTraderState(example.authority),
          getOpenPositions(example.authority),
        ]);
        const subaccount = trader.snapshot.subaccounts[0];
        const margin = subaccount?.margin;
        return {
          ...example,
          live: positions.length > 0,
          positionCount: positions.length,
          riskTier: margin?.riskTier ?? "unknown",
          effectiveCollateralUsd: Number(margin?.effectiveCollateral.ui ?? 0),
          slot: trader.slot,
        };
      } catch {
        return {
          ...example,
          live: false,
          positionCount: 0,
          riskTier: "unavailable",
          effectiveCollateralUsd: 0,
          slot: 0,
        };
      }
    }),
  );
  return NextResponse.json(
    {
      source: "live",
      fetchedAt: Date.now(),
      examples: examples.filter((example) => example.live),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
