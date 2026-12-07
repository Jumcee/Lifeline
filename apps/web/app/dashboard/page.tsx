"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";

interface TraderResponse {
  source: "rest" | "recorded";
  fetchedAt: number;
  state: unknown;
}

function formatJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

export default function DashboardPage(): JSX.Element {
  const search = useSearchParams();
  const authority = search.get("watch") ?? "";
  const demo = search.get("demo") === "1";
  const [data, setData] = useState<TraderResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [shock, setShock] = useState(0);

  useEffect(() => {
    if (!authority && !demo) {
      setLoading(false);
      setError("Enter a Phoenix authority with ?watch=<public key> to load real data.");
      return;
    }

    let cancelled = false;
    const load = async (): Promise<void> => {
      setLoading(true);
      setError(null);
      try {
        const url = demo
          ? "/demo/recorded.json"
          : `/api/phoenix/trader?authority=${encodeURIComponent(authority)}`;
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) {
          throw new Error(`Phoenix data request failed (${response.status})`);
        }
        const payload = (await response.json()) as TraderResponse;
        if (!cancelled) {
          setData(payload);
        }
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "Unknown data error");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };
    void load();
    const id = demo ? undefined : window.setInterval(() => void load(), 5_000);
    return () => {
      cancelled = true;
      if (id !== undefined) window.clearInterval(id);
    };
  }, [authority, demo]);

  const sourceLabel = useMemo(() => {
    if (demo) return "RECORDED DATA";
    if (data?.source === "rest") return "REST POLLING · REAL PHOENIX RESPONSE";
    return "DISCONNECTED";
  }, [data?.source, demo]);

  return (
    <main>
      <nav>
        <a href="/">← Lifeline</a>
        <b>HEALTH MONITOR</b>
        <span className={data ? "status" : "critical"}>{sourceLabel}</span>
      </nav>
      {demo && (
        <p className="banner">
          RECORDED DATA — this route only loads a saved, real Phoenix snapshot. No snapshot is bundled yet.
        </p>
      )}
      {loading && <section className="panel">Loading Phoenix trader state…</section>}
      {error && (
        <section className="panel">
          <p className="critical">DATA UNAVAILABLE</p>
          <p>{error}</p>
          <p className="note">No portfolio, price, health, or rescue number is fabricated when Phoenix data is unavailable.</p>
        </section>
      )}
      {data && (
        <>
          <section className="panel">
            <p>RAW PHOENIX TRADER STATE</p>
            <p className="note">
              Received {new Date(data.fetchedAt).toLocaleString()}. Margin presentation is held back until the Rise
              margin-calculator adapter has verified this account’s input shape.
            </p>
            <pre className="raw-data">{formatJson(data.state)}</pre>
          </section>
          <section className="panel">
            <p>STRESS TEST</p>
            <span className="simulation">DISABLED UNTIL PHOENIX MARGIN INPUTS ARE VERIFIED</span>
            <input
              aria-label="Stress shock"
              type="range"
              min="-30"
              max="30"
              step="0.5"
              value={shock}
              onChange={(event) => setShock(Number(event.target.value))}
              disabled
            />
            <p className="note">Requested shock: {shock}% (not evaluated).</p>
          </section>
        </>
      )}
      <section className="panel">
        <p>GUARDIAN · MODE C</p>
        <p>Receipts-only. It cannot trade, reduce, open, increase, or withdraw.</p>
      </section>
      <footer>Never treat estimates as guarantees. Not financial advice.</footer>
    </main>
  );
}
