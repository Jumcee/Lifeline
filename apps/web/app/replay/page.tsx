"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReplayResult } from "@lifeline/core/replay";

type ReplayPayload = ReplayResult & {
  source: "phoenix-candles";
  fetchedAt: string;
};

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

const timeLabel = (value: number | null | undefined): string =>
  value === null || value === undefined
    ? "—"
    : `${new Date(value).toISOString().slice(5, 16).replace("T", " ")} UTC`;

function HealthPath({ replay }: { replay: ReplayPayload }): JSX.Element {
  const width = 680;
  const height = 180;
  const pad = 22;
  const span = Math.max(1, replay.window.end - replay.window.start);
  const x = (time: number): number =>
    pad + ((time - replay.window.start) / span) * (width - pad * 2);
  const y = (health: number): number =>
    height - pad - Math.max(0, Math.min(1, health)) * (height - pad * 2);
  const line = replay.path
    .map(
      (point, index) =>
        `${index === 0 ? "M" : "L"}${x(point.time).toFixed(1)},${y(point.healthPct).toFixed(1)}`,
    )
    .join(" ");
  const alertX = replay.firstAlert ? x(replay.firstAlert.time) : null;
  const liquidationX = replay.liquidation ? x(replay.liquidation.time) : null;

  return (
    <svg
      className="replay-chart"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Simulated account health through the historical window"
    >
      {[0.35, 0.2, 0].map((level) => (
        <g key={level}>
          <line
            x1={pad}
            x2={width - pad}
            y1={y(level)}
            y2={y(level)}
            stroke="#203243"
            strokeDasharray={level === 0 ? undefined : "4 6"}
          />
          <text x={pad + 4} y={y(level) - 4} fill="#8194a8" fontSize="10">
            {level === 0 ? "liquidation" : pct(level, 0)}
          </text>
        </g>
      ))}
      {alertX !== null ? (
        <line
          x1={alertX}
          x2={alertX}
          y1={pad}
          y2={height - pad}
          stroke="#ffb454"
          strokeDasharray="4 4"
        />
      ) : null}
      {liquidationX !== null ? (
        <line
          x1={liquidationX}
          x2={liquidationX}
          y1={pad}
          y2={height - pad}
          stroke="#ff6874"
          strokeDasharray="4 4"
        />
      ) : null}
      <path d={line} fill="none" stroke="#69d3a7" strokeWidth="2.5" />
      {replay.firstAlert ? (
        <text
          x={Math.min(width - 120, alertX ?? pad)}
          y={pad + 10}
          fill="#ffb454"
          fontSize="10"
        >
          alert
        </text>
      ) : null}
      {replay.liquidation ? (
        <text
          x={Math.min(width - 60, liquidationX ?? pad)}
          y={pad + 24}
          fill="#ff6874"
          fontSize="10"
        >
          liquidation
        </text>
      ) : null}
    </svg>
  );
}

export default function Replay(): JSX.Element {
  const [leverage, setLeverage] = useState(10);
  const [symbol, setSymbol] = useState("SOL");
  const [replay, setReplay] = useState<ReplayPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (nextSymbol: string, nextLeverage: number) => {
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams({
        symbol: nextSymbol,
        leverage: String(nextLeverage),
        notionalUsd: "8000",
        walletUsdc: "5000",
      });
      const response = await fetch(`/api/replay?${query.toString()}`, {
        cache: "no-store",
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Replay failed");
      setReplay(body as ReplayPayload);
    } catch (cause) {
      setReplay(null);
      setError(cause instanceof Error ? cause.message : "Replay failed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load("SOL", 10);
    // Initial real window; reloads are explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sample = useMemo(() => {
    if (!replay) return [];
    const points = replay.path;
    const step = Math.max(1, Math.floor(points.length / 6));
    return points.filter(
      (_, index) => index % step === 0 || index === points.length - 1,
    );
  }, [replay]);

  return (
    <main>
      <nav>
        <a href="/dashboard?demo=1">← Dashboard</a>
        <b>CRASH REPLAY</b>
      </nav>

      <section className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">REAL PHOENIX 1-MINUTE CANDLES</p>
            <h1>What would the crash have done?</h1>
          </div>
          <span className="tag simulation">SIMULATED POSITION</span>
        </div>
        <p className="lede">
          A hypothetical position is replayed through real Phoenix prices using
          the same health, severity, liquidation and rescue code that runs live.
          The position is simulated; the candles and result are not.
        </p>

        <div className="watch-form" style={{ marginTop: 18 }}>
          <input
            value={symbol}
            onChange={(event) => setSymbol(event.target.value.toUpperCase())}
            aria-label="Market symbol"
            style={{ maxWidth: 110 }}
          />
          <label className="note" style={{ alignSelf: "center" }}>
            Leverage
            <input
              type="range"
              min={2}
              max={10}
              value={leverage}
              onChange={(event) => setLeverage(Number(event.target.value))}
              style={{ marginLeft: 10, verticalAlign: "middle" }}
            />{" "}
            {leverage}×
          </label>
          <button
            type="button"
            onClick={() => void load(symbol, leverage)}
            disabled={loading}
          >
            {loading ? "Replaying…" : "Replay window"}
          </button>
        </div>
        <p className="note">
          Default window: 2026-12-04 21:30–23:30 UTC, the recent SOL drawdown.
          Notional $8,000, 50% maintenance ratio, $5,000 rescue wallet cap.
        </p>

        {error ? <p className="bad">{error}</p> : null}
        {!replay && loading ? <div className="skeleton" /> : null}

        {replay ? (
          <>
            <h2 className="replay-headline">{replay.headline}</h2>
            <div className="metrics">
              <label>
                15m drop
                <b className="bad">{pct(replay.drop?.percent)}</b>
              </label>
              <label>
                Entry
                <b>{usd(replay.position.entryPrice)}</b>
              </label>
              <label>
                Position
                <b>
                  {usd(replay.position.notionalUsd, 0)} ·{" "}
                  {replay.position.leverage}×
                </b>
              </label>
              <label>
                First alert
                <b>{timeLabel(replay.firstAlert?.time)}</b>
              </label>
              <label>
                Liquidation
                <b>{timeLabel(replay.liquidation?.time)}</b>
              </label>
              <label>
                Alert lead
                <b>
                  {replay.leadTimeMinutes === null
                    ? "no alert"
                    : `${replay.leadTimeMinutes.toFixed(0)} min`}
                </b>
              </label>
            </div>

            <HealthPath replay={replay} />

            <div className="rescue-grid">
              <div className={replay.rescue?.saved ? "recommended" : undefined}>
                <span>Counterfactual rescue</span>
                <strong>
                  {replay.rescue
                    ? replay.rescue.kind === "add_collateral"
                      ? `Add ${usd(replay.rescue.amountUsdc)}`
                      : `Reduce ${pct(replay.rescue.closeFraction)}`
                    : "No alert before liquidation"}
                </strong>
                <small>
                  {replay.rescue
                    ? `${replay.rescue.note} Result: ${
                        replay.rescue.saved
                          ? "survived the window"
                          : "still liquidated"
                      }. Final health ${pct(replay.rescue.finalHealthPct)}.`
                    : "The replay found no actionable alert ahead of the liquidation."}
                </small>
              </div>
              <div>
                <span>Window</span>
                <strong>{replay.window.candleCount} candles</strong>
                <small>
                  {timeLabel(replay.window.start)} →{" "}
                  {timeLabel(replay.window.end)} · {replay.symbol}
                </small>
              </div>
            </div>

            <table className="replay-table">
              <thead>
                <tr>
                  <th>Time (UTC)</th>
                  <th>Price</th>
                  <th>Equity</th>
                  <th>Health</th>
                  <th>Severity</th>
                </tr>
              </thead>
              <tbody>
                {sample.map((point) => (
                  <tr
                    key={point.time}
                    className={
                      point.liquidated
                        ? "critical"
                        : point.severity === "WARNING"
                          ? "warning"
                          : undefined
                    }
                  >
                    <td>{timeLabel(point.time)}</td>
                    <td>{usd(point.close)}</td>
                    <td>{usd(point.equityUsd)}</td>
                    <td>{pct(point.healthPct)}</td>
                    <td>{point.liquidated ? "LIQUIDATED" : point.severity}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <p className="note">
              Source: Phoenix public candles at{" "}
              {new Date(replay.fetchedAt).toISOString().slice(0, 16)} UTC. The
              position, entry and rescue are assumptions; the price path is
              real. Estimates exclude fees, funding, slippage and jumps.
            </p>
          </>
        ) : null}
      </section>
    </main>
  );
}
