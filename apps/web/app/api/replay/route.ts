import { NextRequest, NextResponse } from "next/server";
import { getCandles } from "@lifeline/core/phoenix";
import { replayPosition } from "@lifeline/core/replay";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** Real Phoenix 1-minute window around the 2026-12-04 SOL drawdown. */
const DEFAULT_START = Date.UTC(2026, 11, 4, 21, 30);
const DEFAULT_END = Date.UTC(2026, 11, 4, 23, 30);

const SYMBOL = /^[A-Z0-9]{2,12}$/;

export async function GET(request: NextRequest): Promise<NextResponse> {
  const params = request.nextUrl.searchParams;
  const symbol = (params.get("symbol") ?? "SOL").toUpperCase();
  if (!SYMBOL.test(symbol)) {
    return NextResponse.json(
      { error: "symbol must look like SOL or BTC." },
      { status: 400 },
    );
  }
  const start = Number(params.get("start") ?? DEFAULT_START);
  const end = Number(params.get("end") ?? DEFAULT_END);
  const leverage = Number(params.get("leverage") ?? "10");
  const notionalUsd = Number(params.get("notionalUsd") ?? "8000");
  const walletUsdc = Number(params.get("walletUsdc") ?? "5000");

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start >= end ||
    end - start > 24 * 60 * 60 * 1_000
  ) {
    return NextResponse.json(
      { error: "start/end must define a window up to 24 hours." },
      { status: 400 },
    );
  }
  if (
    !Number.isFinite(leverage) ||
    leverage < 1 ||
    leverage > 10 ||
    !Number.isFinite(notionalUsd) ||
    notionalUsd < 100 ||
    notionalUsd > 1_000_000
  ) {
    return NextResponse.json(
      { error: "leverage must be 1–10 and notionalUsd 100–1,000,000." },
      { status: 400 },
    );
  }

  try {
    const candles = await getCandles(symbol, "1m", 1500, start, end);
    if (candles.length < 2) {
      return NextResponse.json(
        { error: "Phoenix returned no candles for that window." },
        { status: 404 },
      );
    }
    const result = replayPosition(
      candles,
      {
        symbol,
        side: "long",
        entryPrice: candles[0].open,
        notionalUsd,
        leverage,
      },
      {
        walletUsdc:
          Number.isFinite(walletUsdc) && walletUsdc > 0 ? walletUsdc : 5_000,
      },
    );
    return NextResponse.json(
      {
        ...result,
        source: "phoenix-candles",
        fetchedAt: new Date().toISOString(),
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (cause) {
    return NextResponse.json(
      {
        error:
          cause instanceof Error ? cause.message : "Replay request failed.",
      },
      { status: 502 },
    );
  }
}
