"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { LivePortfolioPayload } from "@lifeline/core/phoenix";
import type {
  PortfolioHealth,
  PositionHealth,
  StressResult,
} from "@lifeline/core";
import { stressPortfolio } from "@lifeline/core/stress";

type RecordedPayload = Omit<LivePortfolioPayload, "source"> & {
  source: "recorded";
  capturedAt: string;
};

type Payload = LivePortfolioPayload | RecordedPayload;

interface ExamplesResponse {
  examples: Array<{
    authority: string;
    label: string;
    description: string;
    positionCount: number;
    riskTier: string;
    effectiveCollateralUsd: number;
  }>;
}

const usd = (value: number | null | undefined, digits = 2): string =>
  value === null || value === undefined || !Number.isFinite(value)
    ? "—"
    : `$${value.toLocaleString(undefined, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      })}`;

const pct = (value: number | null | undefined, digits = 1): string =>
  value === null || value === undefined || !Number.isFinite(value)
    ? "—"
    : `${(value * 100).toFixed(digits)}%`;

const price = (value: number | null | undefined): string =>
  value === null || value === undefined || !Number.isFinite(value)
    ? "—"
    : `$${value.toLocaleString(undefined, {
        maximumFractionDigits: value < 10 ? 4 : 2,
      })}`;

const shortKey = (value: string): string =>
  value.length > 12 ? `${value.slice(0, 5)}…${value.slice(-5)}` : value;

const severityClass: Record<string, string> = {
  OK: "ok",
  WATCH: "watch",
  WARNING: "warning",
  CRITICAL: "critical",
};

function HealthGauge({ health }: { health: PortfolioHealth }): JSX.Element {
  const length = Math.PI * 90;
  const filled = Math.max(0.01, Math.min(1, health.healthPct)) * length;
  return (
    <div className="gauge">
      <svg
        viewBox="0 0 200 120"
        role="img"
        aria-label={`Health ${pct(health.healthPct)}`}
      >
        <path
          d="M10 105 A90 90 0 0 1 190 105"
          fill="none"
          stroke="#203243"
          strokeWidth="16"
          strokeLinecap="round"
        />
        <path
          d="M10 105 A90 90 0 0 1 190 105"
          fill="none"
          className={`gauge-fill ${severityClass[health.severity] ?? "ok"}`}
          strokeWidth="16"
          strokeLinecap="round"
          strokeDasharray={`${filled} ${length}`}
        />
      </svg>
      <div className="gauge-label">
        <strong className="mono">{pct(health.healthPct)}</strong>
        <span>{health.riskTierLabel}</span>
      </div>
    </div>
  );
}

function DataStatus({ payload }: { payload: Payload }): JSX.Element {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, []);
  const age = Math.max(0, Math.round((now - payload.fetchedAt) / 1_000));
  const recorded = payload.source === "recorded";
  const live = !recorded && age <= 15 && payload.exchangeStatus.active;
  const label = recorded ? "RECORDED" : live ? "LIVE" : "STALE";
  return (
    <div
      className={`data-status ${recorded ? "recorded" : live ? "live" : "stale"}`}
    >
      <span className="dot" />
      <b>{label}</b>
      <span>
        {recorded
          ? "saved real snapshot"
          : `${age}s ago · slot ${payload.trader.slot.toLocaleString()}`}
      </span>
    </div>
  );
}

function PositionCard({
  position,
  selected,
  onSelect,
}: {
  position: PositionHealth;
  selected: boolean;
  onSelect: () => void;
}): JSX.Element {
  const leverage =
    position.entryPrice && position.entryPrice > 0
      ? position.markPrice / Math.abs(position.markPrice - position.entryPrice)
      : null;
  return (
    <button
      type="button"
      className={`position-card ${selected ? "selected" : ""}`}
      onClick={onSelect}
    >
      <div className="position-head">
        <b>{position.symbol}</b>
        <span className={`side ${position.side}`}>{position.side}</span>
      </div>
      <div className="position-grid">
        <span>Size</span>
        <b className="mono">
          {position.sizeBase.toLocaleString(undefined, {
            maximumFractionDigits: 4,
          })}
        </b>
        <span>Mark</span>
        <b className="mono">{price(position.markPrice)}</b>
        <span>Liq</span>
        <b className="mono">{price(position.liqPrice)}</b>
        <span>Distance</span>
        <b className="mono">{pct(position.distanceToLiqPct)}</b>
        <span>15 min liq.</span>
        <b
          className={`mono ${position.liqProb15m !== null && position.liqProb15m >= 0.15 ? "bad" : ""}`}
        >
          {pct(position.liqProb15m)}
        </b>
        <span>Leverage</span>
        <b className="mono">
          {leverage && Number.isFinite(leverage)
            ? `${leverage.toFixed(1)}x`
            : "—"}
        </b>
      </div>
    </button>
  );
}

function LiqLadder({ position }: { position: PositionHealth }): JSX.Element {
  const liq = position.liqPrice;
  const warning =
    liq !== null
      ? position.side === "long"
        ? position.markPrice - (position.markPrice - liq) * 0.35
        : position.markPrice + (liq - position.markPrice) * 0.35
      : null;
  const critical =
    liq !== null
      ? position.side === "long"
        ? position.markPrice - (position.markPrice - liq) * 0.65
        : position.markPrice + (liq - position.markPrice) * 0.65
      : null;
  return (
    <div className="ladder">
      <div className="ladder-title">
        <b>Liquidation ladder</b>
        <span className="note">{position.symbol}</span>
      </div>
      <div className="ladder-row watched">
        <span>Mark now</span>
        <b className="mono">{price(position.markPrice)}</b>
      </div>
      <div className="ladder-row warning">
        <span>WATCH trigger</span>
        <b className="mono">{price(warning)}</b>
      </div>
      <div className="ladder-row critical">
        <span>CRITICAL trigger</span>
        <b className="mono">{price(critical)}</b>
      </div>
      <div className="ladder-row liquidatable">
        <span>Phoenix liquidation price</span>
        <b className="mono">{price(position.liqPrice)}</b>
      </div>
      <p className="note">
        Trigger prices are the severity bands applied to the distance between
        the live mark and Phoenix&apos;s liquidation price.
      </p>
    </div>
  );
}

function StressPanel({
  payload,
  selected,
}: {
  payload: Payload;
  selected: PositionHealth | null;
}): JSX.Element {
  const [shock, setShock] = useState(-10);
  const [allMarkets, setAllMarkets] = useState(false);
  const disabled = payload.account.collateralKind === "spot";
  const result: StressResult | null = useMemo(() => {
    if (disabled) return null;
    try {
      return stressPortfolio(
        payload.account,
        shock,
        allMarkets || !selected ? "ALL" : selected.symbol,
        payload.volatilities,
      );
    } catch {
      return null;
    }
  }, [
    allMarkets,
    disabled,
    payload.account,
    payload.volatilities,
    selected,
    shock,
  ]);

  return (
    <section className="panel">
      <div className="panel-head">
        <p>STRESS TEST</p>
        <span className="tag simulation">SIMULATION</span>
      </div>
      {disabled ? (
        <div className="notice">
          Stress test supports USDC-collateral accounts. This account holds spot
          collateral, so Phoenix&apos;s on-chain liquidation price is shown
          instead.
        </div>
      ) : (
        <>
          <label className="stress-label">
            <span>
              What if{" "}
              {allMarkets || !selected ? "every market" : selected.symbol} moves
              <b className="mono">
                {" "}
                {shock > 0 ? "+" : ""}
                {shock.toFixed(1)}%
              </b>{" "}
              now?
            </span>
            <input
              aria-label="Stress shock"
              type="range"
              min="-30"
              max="30"
              step="0.5"
              value={shock}
              onChange={(event) => setShock(Number(event.target.value))}
            />
          </label>
          <div className="chips">
            {[-20, -10, -5, 0, 5, 10, 20].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setShock(preset)}
                className={shock === preset ? "active" : ""}
              >
                {preset > 0 ? "+" : ""}
                {preset}%
              </button>
            ))}
            <button
              type="button"
              onClick={() => setAllMarkets((value) => !value)}
              className={allMarkets ? "active" : ""}
            >
              All markets
            </button>
          </div>
          {result && (
            <div className={`outcome ${result.wouldLiquidate ? "bad" : ""}`}>
              <b>
                {result.wouldLiquidate
                  ? "Liquidatable at this shock"
                  : "Still safe at this shock"}
              </b>
              <div className="metrics">
                <label>
                  Health
                  <b>{pct(result.newHealthPct)}</b>
                </label>
                <label>
                  Buffer
                  <b>{usd(result.newBufferUsd)}</b>
                </label>
                <label>
                  New liq. distance
                  <b>{pct(result.newLiqDistancePct)}</b>
                </label>
                <label>
                  New 15 min chance
                  <b>{pct(result.newProb)}</b>
                </label>
              </div>
              <p className="note">
                Recomputes Phoenix&apos;s published maintenance and uPnL risk
                factors at the shocked mark. Excludes funding, fees, and jumps.
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function RescuePanel({ payload }: { payload: Payload }): JSX.Element {
  const plan = payload.rescue;
  const add = plan.options.find((option) => option.kind === "add_collateral");
  const reduce = plan.options.find((option) => option.kind === "reduce");
  return (
    <section className="panel">
      <div className="panel-head">
        <p>RESCUE PLAN</p>
        <span className="tag simulation">ESTIMATE</span>
      </div>
      <p className="note">
        Target: 15 min liquidation chance ≤ {pct(plan.target.maxLiqProb15m, 0)}{" "}
        and liquidation distance ≥ {pct(plan.target.minDistancePct, 0)}. No
        amount is trusted from a URL; the rescue page recomputes from live
        state.
      </p>
      <div className="rescue-grid">
        <div
          className={plan.recommended === "add_collateral" ? "recommended" : ""}
        >
          <span>Option A · Add collateral</span>
          <strong className="mono">
            {add?.feasible ? usd(add.amountUsdc, 2) : "Not feasible"}
          </strong>
          <small>
            {add?.feasible
              ? `New liq. distance ${pct(add.newDistancePct)} · chance ${pct(add.newProb)}`
              : (add?.reason ?? "Unavailable")}
          </small>
        </div>
        <div className={plan.recommended === "reduce" ? "recommended" : ""}>
          <span>Option B · Reduce position</span>
          <strong className="mono">
            {reduce?.feasible
              ? pct((reduce.closeFraction ?? 0) * 100, 1)
              : "Not feasible"}
          </strong>
          <small>
            {reduce?.feasible
              ? `Close ${reduce.baseUnits?.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${plan.symbol} · distance ${pct(reduce.newDistancePct)}`
              : (reduce?.reason ?? "Unavailable")}
          </small>
        </div>
      </div>
      <a
        className="button"
        href={`/rescue?watch=${encodeURIComponent(payload.account.authority)}`}
      >
        Review rescue
      </a>
    </section>
  );
}

function Dashboard(): JSX.Element {
  const search = useSearchParams();
  const authority = search.get("watch") ?? "";
  const demo = search.get("demo") === "1";
  const [payload, setPayload] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(authority || demo));
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [examples, setExamples] = useState<ExamplesResponse["examples"]>([]);

  const load = useCallback(async (): Promise<void> => {
    if (!authority && !demo) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const url = demo
        ? "/demo/recorded.json"
        : `/api/phoenix/portfolio?authority=${encodeURIComponent(authority)}`;
      const response = await fetch(url, { cache: "no-store" });
      const body = (await response.json()) as Payload | { error?: string };
      if (!response.ok) {
        throw new Error(
          "error" in body && body.error
            ? body.error
            : `Phoenix request failed (${response.status})`,
        );
      }
      setPayload(body as Payload);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unknown data error");
    } finally {
      setLoading(false);
    }
  }, [authority, demo]);

  useEffect(() => {
    void load();
    if (demo || !authority) return;
    const id = window.setInterval(() => void load(), 5_000);
    return () => window.clearInterval(id);
  }, [authority, demo, load]);

  useEffect(() => {
    if (authority || demo) return;
    fetch("/api/phoenix/examples", { cache: "no-store" })
      .then((response) => response.json())
      .then((body: ExamplesResponse) => setExamples(body.examples ?? []))
      .catch(() => setExamples([]));
  }, [authority, demo]);

  const selected =
    payload?.portfolio.positions.find(
      (position) => position.symbol === selectedSymbol,
    ) ??
    payload?.portfolio.positions.find((position) => position.side === "long") ??
    payload?.portfolio.positions[0] ??
    null;

  if (!authority && !demo) {
    return (
      <>
        <nav>
          <a href="/">← Lifeline</a>
          <b>WATCH MODE</b>
          <span className="status">READ ONLY</span>
        </nav>
        <section className="panel">
          <h1>Watch any Phoenix account</h1>
          <p className="note">
            Read-only. Lifeline reads public trader state, mark prices, and
            candles from Phoenix. Rescue is disabled in Watch mode.
          </p>
          <form
            className="watch-form"
            onSubmit={(event) => {
              event.preventDefault();
              const input = new FormData(event.currentTarget).get("authority");
              if (typeof input === "string" && input.trim()) {
                window.location.href = `/dashboard?watch=${encodeURIComponent(input.trim())}`;
              }
            }}
          >
            <input
              name="authority"
              placeholder="Phoenix authority public key"
            />
            <button type="submit">Watch</button>
          </form>
          <div className="examples">
            {examples.map((example) => (
              <a
                key={example.authority}
                className="example"
                href={`/dashboard?watch=${encodeURIComponent(example.authority)}`}
              >
                <b>{example.label}</b>
                <span>
                  {example.positionCount} live positions ·{" "}
                  {usd(example.effectiveCollateralUsd, 0)} collateral
                </span>
                <code>{shortKey(example.authority)}</code>
              </a>
            ))}
            {examples.length === 0 && (
              <p className="note">Re-verifying live example accounts…</p>
            )}
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      <nav>
        <a href="/">← Lifeline</a>
        <b>HEALTH MONITOR</b>
        {payload ? (
          <DataStatus payload={payload} />
        ) : (
          <span className="status">LOADING</span>
        )}
      </nav>

      {demo && (
        <p className="banner">
          RECORDED DATA — a saved snapshot of real Phoenix state. Nothing on
          this page is live.
        </p>
      )}

      {loading && !payload && (
        <section className="panel skeleton">
          <p>
            Loading real Phoenix trader state, positions, mark prices, candles…
          </p>
        </section>
      )}

      {error && (
        <section className="panel">
          <p className="critical">DATA UNAVAILABLE</p>
          <p>{error}</p>
          <p className="note">
            No health, price, probability, or rescue number is fabricated when
            Phoenix data is unavailable.
          </p>
          <button type="button" onClick={() => void load()}>
            Retry
          </button>
        </section>
      )}

      {payload && (
        <>
          {!payload.exchangeStatus.active && (
            <p className="banner critical">
              Phoenix exchange status: {payload.exchangeStatus.runningState}.
              Data may be stale.
            </p>
          )}
          {payload.portfolio.stale && payload.source === "live" && (
            <p className="banner">
              DATA STALE — last Phoenix update is over 15 seconds old.
            </p>
          )}

          <section className="hero-row">
            <div className="panel health-panel">
              <div className="panel-head">
                <p>ACCOUNT HEALTH</p>
                <span
                  className={`tag ${severityClass[payload.portfolio.severity] ?? "ok"}`}
                >
                  {payload.portfolio.severity}
                </span>
              </div>
              <HealthGauge health={payload.portfolio} />
              <div className="metrics">
                <label>
                  Buffer
                  <b>{usd(payload.portfolio.bufferUsd)}</b>
                </label>
                <label>
                  Effective collat.
                  <b>{usd(payload.portfolio.effectiveCollateralUsd)}</b>
                </label>
                <label>
                  Maintenance
                  <b>{usd(payload.portfolio.maintenanceMarginUsd)}</b>
                </label>
                <label>
                  Worst 15 min chance
                  <b>{pct(payload.portfolio.liqProb15m)}</b>
                </label>
              </div>
              <p className="note">
                Source: Phoenix trader state ·{" "}
                {payload.portfolio.collateralKind === "spot"
                  ? "spot collateral detected"
                  : "USDC collateral"}
                . 15 minute chance uses 1-minute log-return volatility over the
                trailing hour.
              </p>
            </div>

            <div className="panel">
              <div className="panel-head">
                <p>POSITIONS</p>
                <span className="note">
                  {payload.portfolio.positions.length} open
                </span>
              </div>
              <div className="positions">
                {payload.portfolio.positions.slice(0, 8).map((position) => (
                  <PositionCard
                    key={position.symbol}
                    position={position}
                    selected={selected?.symbol === position.symbol}
                    onSelect={() => setSelectedSymbol(position.symbol)}
                  />
                ))}
                {payload.portfolio.positions.length === 0 && (
                  <p className="note">
                    No open positions — nothing to protect for this account.
                  </p>
                )}
              </div>
            </div>
          </section>

          <section className="hero-row">
            {selected && <LiqLadder position={selected} />}
            <StressPanel payload={payload} selected={selected} />
          </section>

          <RescuePanel payload={payload} />

          <section className="panel">
            <div className="panel-head">
              <p>PHOENIX DATA</p>
              <span className="note">public REST</span>
            </div>
            <p className="note break">
              Authority <code>{payload.account.authority}</code> · slot{" "}
              {payload.trader.slot.toLocaleString()} ·{" "}
              {payload.openPositions.length} open positions matched to{" "}
              {payload.portfolio.positions.length} margin positions.
            </p>
          </section>
        </>
      )}

      <section className="panel guardian">
        <div className="panel-head">
          <p>GUARDIAN · MODE C</p>
          <span className="tag">RECEIPTS ONLY</span>
        </div>
        <p>
          The shipped Guardian code can record alert and rescue receipts. It has
          no trading path: it cannot open, increase, reduce, or withdraw.
          Automated on-chain deleveraging is not claimed.
        </p>
      </section>
      <footer>
        Estimates only. Not financial advice. Unaudited hackathon code. Lifeline
        never holds funds.
      </footer>
    </>
  );
}

export default function DashboardPage(): JSX.Element {
  return (
    <main>
      <Suspense fallback={<p className="panel">Loading dashboard…</p>}>
        <Dashboard />
      </Suspense>
    </main>
  );
}
