import { NextRequest, NextResponse } from "next/server";
import { loadLivePortfolio } from "@lifeline/core/phoenix";
import {
  buildRescueTransaction,
  simulateRescueTransaction,
} from "@lifeline/core/rescue-tx";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const PUBKEY = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const MAX_DEPOSIT_USDC = 10_000;

interface RescueBody {
  authority?: string;
  kind?: "add_collateral" | "reduce";
  amountUsdc?: number;
  symbol?: string;
  closeFraction?: number;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  let body: RescueBody;
  try {
    body = (await request.json()) as RescueBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const authority = body.authority?.trim();
  if (!authority || !PUBKEY.test(authority)) {
    return NextResponse.json(
      { error: "A valid Phoenix authority public key is required." },
      { status: 400 },
    );
  }
  if (body.kind !== "add_collateral" && body.kind !== "reduce") {
    return NextResponse.json(
      { error: "kind must be add_collateral or reduce." },
      { status: 400 },
    );
  }

  try {
    if (body.kind === "add_collateral") {
      const amountUsdc = Number(body.amountUsdc);
      if (!Number.isFinite(amountUsdc) || amountUsdc <= 0) {
        return NextResponse.json(
          { error: "amountUsdc must be greater than zero." },
          { status: 400 },
        );
      }
      if (amountUsdc > MAX_DEPOSIT_USDC) {
        return NextResponse.json(
          { error: `amountUsdc is capped at ${MAX_DEPOSIT_USDC}.` },
          { status: 400 },
        );
      }
      const exactAmount = Math.round(amountUsdc * 1_000_000) / 1_000_000;
      const portfolio = await loadLivePortfolio(authority, {
        walletUsdc: exactAmount,
      });
      const built = await buildRescueTransaction({
        kind: "add_collateral",
        authority,
        amountUsdc: exactAmount,
      });
      const simulation = await simulateRescueTransaction(built.transaction);
      return NextResponse.json(
        {
          label: "SIMULATED",
          authority,
          kind: "add_collateral",
          amountUsdc: exactAmount,
          instructions: built.instructions,
          transaction: built.transaction,
          blockhash: built.blockhash,
          lastValidBlockHeight: built.lastValidBlockHeight,
          plan: portfolio.rescue,
          portfolio: {
            healthPct: portfolio.portfolio.healthPct,
            riskTierLabel: portfolio.portfolio.riskTierLabel,
            severity: portfolio.portfolio.severity,
          },
          simulation,
        },
        { headers: { "cache-control": "no-store" } },
      );
    }

    const symbol = body.symbol?.trim().toUpperCase();
    const closeFraction = Number(body.closeFraction);
    if (!symbol) {
      return NextResponse.json(
        { error: "A position symbol is required to reduce." },
        { status: 400 },
      );
    }
    if (
      !Number.isFinite(closeFraction) ||
      closeFraction <= 0 ||
      closeFraction > 1
    ) {
      return NextResponse.json(
        { error: "closeFraction must be greater than 0 and at most 1." },
        { status: 400 },
      );
    }

    const portfolio = await loadLivePortfolio(authority, { walletUsdc: 0 });
    const position = portfolio.account.positions.find(
      (candidate) => candidate.symbol === symbol,
    );
    if (!position) {
      return NextResponse.json(
        { error: `No open ${symbol} position for this authority.` },
        { status: 404 },
      );
    }
    const exactFraction = Math.round(closeFraction * 10_000) / 10_000;
    const baseUnits = position.sizeBase * exactFraction;
    const built = await buildRescueTransaction({
      kind: "reduce",
      authority,
      symbol,
      side: position.side,
      baseUnits,
    });
    const simulation = await simulateRescueTransaction(built.transaction);
    return NextResponse.json(
      {
        label: "SIMULATED",
        authority,
        kind: "reduce",
        symbol,
        side: position.side,
        closeFraction: exactFraction,
        baseUnits,
        markPrice: position.markPrice,
        instructions: built.instructions,
        transaction: built.transaction,
        blockhash: built.blockhash,
        lastValidBlockHeight: built.lastValidBlockHeight,
        plan: portfolio.rescue,
        portfolio: {
          healthPct: portfolio.portfolio.healthPct,
          riskTierLabel: portfolio.portfolio.riskTierLabel,
          severity: portfolio.portfolio.severity,
        },
        simulation,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (cause) {
    return NextResponse.json(
      {
        error:
          cause instanceof Error
            ? cause.message
            : "Rescue build or simulation failed.",
      },
      { status: 502 },
    );
  }
}
