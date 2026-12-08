import { NextRequest, NextResponse } from "next/server";
import { loadLivePortfolio } from "@lifeline/core/phoenix";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PUBKEY = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export async function GET(request: NextRequest): Promise<NextResponse> {
  const authority = request.nextUrl.searchParams.get("authority")?.trim();
  if (!authority || !PUBKEY.test(authority)) {
    return NextResponse.json(
      { error: "A valid Phoenix authority public key is required." },
      { status: 400 },
    );
  }
  const walletUsdc = Number(
    request.nextUrl.searchParams.get("walletUsdc") ?? "0",
  );

  try {
    const payload = await loadLivePortfolio(authority, {
      walletUsdc:
        Number.isFinite(walletUsdc) && walletUsdc > 0 ? walletUsdc : 0,
    });
    return NextResponse.json(payload, {
      headers: { "cache-control": "no-store" },
    });
  } catch (cause) {
    const message =
      cause instanceof Error ? cause.message : "Phoenix request failed";
    return NextResponse.json(
      { error: message, source: "error", fetchedAt: Date.now() },
      { status: 502 },
    );
  }
}
