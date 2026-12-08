"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

interface ExamplesResponse {
  fetchedAt: number;
  examples: Array<{
    authority: string;
    label: string;
    description: string;
    positionCount: number;
    riskTier: string;
    effectiveCollateralUsd: number;
  }>;
}

const shortKey = (value: string): string =>
  value.length > 14 ? `${value.slice(0, 6)}…${value.slice(-6)}` : value;

export default function Home(): JSX.Element {
  const [watch, setWatch] = useState("");
  const [examples, setExamples] = useState<ExamplesResponse["examples"]>([]);
  const router = useRouter();

  useEffect(() => {
    fetch("/api/phoenix/examples", { cache: "no-store" })
      .then((response) => response.json())
      .then((body: ExamplesResponse) => setExamples(body.examples ?? []))
      .catch(() => setExamples([]));
  }, []);

  return (
    <main>
      <nav>
        <b>LIFELINE</b>
        <div className="nav-links">
          <a href="/replay">Crash replay</a>
          <a href="/guardian">Guardian</a>
          <a href="/receipts">Receipts</a>
        </div>
      </nav>

      <section className="hero">
        <p className="eyebrow">PHOENIX PERPS · NON-CUSTODIAL · WATCH MODE</p>
        <h1>
          Know before
          <br />
          you&apos;re liquidated.
        </h1>
        <p className="lede">
          Live Phoenix health, liquidation distance, a volatility-based 15
          minute liquidation estimate, a stress test, and a ranked rescue plan.
        </p>
        <div className="actions">
          <form
            className="watch-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (watch.trim()) {
                router.push(
                  `/dashboard?watch=${encodeURIComponent(watch.trim())}`,
                );
              }
            }}
          >
            <input
              value={watch}
              onChange={(event) => setWatch(event.target.value)}
              placeholder="Watch any Phoenix address"
              aria-label="Phoenix authority public key"
            />
            <button type="submit">Watch</button>
          </form>
          <a className="button secondary" href="/dashboard?demo=1">
            Open recorded demo
          </a>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <p>LIVE WATCH EXAMPLES</p>
          <span className="live-pill">
            <span className="dot" />{" "}
            {examples.length > 0 ? "LIVE PHOENIX DATA" : "VERIFYING…"}
          </span>
        </div>
        <p className="note">
          Public on-chain addresses discovered from Phoenix market fills. Every
          metric is recomputed from live Phoenix state; these are not demo
          numbers.
        </p>
        <div className="examples">
          {examples.map((example) => (
            <a
              key={example.authority}
              className="example"
              href={`/dashboard?watch=${encodeURIComponent(example.authority)}`}
            >
              <b>{example.label}</b>
              <span>{example.description}</span>
              <span>
                {example.positionCount} live positions · $
                {example.effectiveCollateralUsd.toLocaleString(undefined, {
                  maximumFractionDigits: 0,
                })}{" "}
                collateral
              </span>
              <code>{shortKey(example.authority)}</code>
            </a>
          ))}
        </div>
      </section>

      <section className="proof">
        <div>
          <strong>15 min</strong>
          <span>volatility-aware risk horizon</span>
        </div>
        <div>
          <strong>1 tap</strong>
          <span>user-signed rescue flow</span>
        </div>
        <div>
          <strong>MODE C</strong>
          <span>receipts-only Guardian, no trading path</span>
        </div>
      </section>

      <footer>
        Estimates only. Not financial advice. Unaudited hackathon code. Lifeline
        never holds funds.
      </footer>
    </main>
  );
}
