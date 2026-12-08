"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { VersionedTransaction } from "@solana/web3.js";
import type { LivePortfolioPayload } from "@lifeline/core/phoenix";

const DEMO_REDUCE = "TEY5zgBjT247DQ5n9EiHrLmHW6TZmxRFRqLqGf4FQNQ";
const DEMO_DEPOSIT = "J7cQBzPGC68ePJj2NCS6uQdg5t9yLmQp4zvNmsCZNbrH";

interface SimulationReport {
  label: "SIMULATED";
  err: unknown;
  logs: string[];
  unitsConsumed: number | null;
  feePayer: string;
  feePayerLamports: number | null;
  simulatedAt: string;
}

interface RescueResponse {
  label: "SIMULATED";
  authority: string;
  kind: "add_collateral" | "reduce";
  amountUsdc?: number;
  symbol?: string;
  side?: "long" | "short";
  closeFraction?: number;
  baseUnits?: number;
  markPrice?: number;
  instructions: Array<{
    programId: string;
    accountCount: number;
    dataLength: number;
  }>;
  transaction: string;
  blockhash: string;
  lastValidBlockHeight: number;
  plan: LivePortfolioPayload["rescue"];
  portfolio: {
    healthPct: number;
    riskTierLabel: string;
    severity: string;
  };
  simulation: SimulationReport;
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

const shortKey = (value: string): string =>
  value.length > 12 ? `${value.slice(0, 5)}…${value.slice(-5)}` : value;

const base64ToBytes = (value: string): Uint8Array => {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
};

function RescueFlow(): JSX.Element {
  const searchParams = useSearchParams();
  const { connection } = useConnection();
  const { publicKey, signTransaction, connected } = useWallet();

  const [authority, setAuthority] = useState(
    searchParams.get("authority") ?? DEMO_REDUCE,
  );
  const [portfolio, setPortfolio] = useState<LivePortfolioPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [kind, setKind] = useState<"add_collateral" | "reduce">("reduce");
  const [addAmount, setAddAmount] = useState(25);
  const [closeFraction, setCloseFraction] = useState(0.25);
  const [result, setResult] = useState<RescueResponse | null>(null);
  const [building, setBuilding] = useState(false);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);
  const [signature, setSignature] = useState<string | null>(null);
  const [confirmedSend, setConfirmedSend] = useState(false);

  const load = useCallback(async (nextAuthority: string) => {
    setLoading(true);
    setLoadError(null);
    setResult(null);
    setSignature(null);
    try {
      const response = await fetch(
        `/api/phoenix/portfolio?authority=${encodeURIComponent(nextAuthority)}&walletUsdc=100`,
        { cache: "no-store" },
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Phoenix request failed");
      setPortfolio(body as LivePortfolioPayload);
    } catch (cause) {
      setPortfolio(null);
      setLoadError(
        cause instanceof Error ? cause.message : "Phoenix request failed",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(authority);
    // Load the initial demo account once; subsequent loads are explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!portfolio) return;
    const add = portfolio.rescue.options.find(
      (option) => option.kind === "add_collateral" && option.feasible,
    );
    if (add && typeof add.amountUsdc === "number" && add.amountUsdc > 0) {
      setAddAmount(Math.ceil(add.amountUsdc * 100) / 100);
    }
    const reduce = portfolio.rescue.options.find(
      (option) => option.kind === "reduce" && option.feasible,
    );
    if (
      reduce &&
      typeof reduce.closeFraction === "number" &&
      reduce.closeFraction > 0
    ) {
      setCloseFraction(Math.ceil(reduce.closeFraction * 100) / 100);
    }
  }, [portfolio]);

  const primary = useMemo(() => {
    if (!portfolio) return null;
    const symbol = portfolio.rescue.symbol;
    return (
      portfolio.account.positions.find(
        (position) => position.symbol === symbol,
      ) ??
      portfolio.account.positions[0] ??
      null
    );
  }, [portfolio]);

  const reduceOption = portfolio?.rescue.options.find(
    (option) => option.kind === "reduce",
  );
  const addOption = portfolio?.rescue.options.find(
    (option) => option.kind === "add_collateral",
  );

  const build = async (): Promise<void> => {
    setBuilding(true);
    setBuildError(null);
    setResult(null);
    setSignature(null);
    try {
      const body =
        kind === "add_collateral"
          ? { authority, kind, amountUsdc: addAmount }
          : {
              authority,
              kind,
              symbol: primary?.symbol,
              closeFraction,
            };
      const response = await fetch("/api/rescue", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Rescue failed");
      setResult(payload as RescueResponse);
    } catch (cause) {
      setBuildError(cause instanceof Error ? cause.message : "Rescue failed");
    } finally {
      setBuilding(false);
    }
  };

  const signAndSend = async (): Promise<void> => {
    if (!result || !signTransaction || !publicKey) return;
    setSigning(true);
    setBuildError(null);
    try {
      if (publicKey.toBase58() !== result.authority) {
        throw new Error(
          "Connected wallet does not match the simulated authority.",
        );
      }
      const transaction = VersionedTransaction.deserialize(
        base64ToBytes(result.transaction),
      );
      const signed = await signTransaction(transaction);
      const sent = await connection.sendRawTransaction(signed.serialize(), {
        skipPreflight: false,
        maxRetries: 3,
      });
      setSignature(sent);
    } catch (cause) {
      setBuildError(
        cause instanceof Error ? cause.message : "Wallet rejected the rescue.",
      );
    } finally {
      setSigning(false);
    }
  };

  const simulationSucceeded = result?.simulation.err === null;
  const walletMatches =
    connected && publicKey && result
      ? publicKey.toBase58() === result.authority
      : false;

  return (
    <main>
      <nav>
        <a href="/dashboard?demo=1">← Dashboard</a>
        <b>RESCUE</b>
      </nav>

      <section className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">SIMULATED · UNSIGNED</p>
            <h1>Restore your safety buffer</h1>
          </div>
          <WalletMultiButton />
        </div>
        <p className="lede">
          Lifeline builds a real Phoenix instruction from live account state and
          simulates it against mainnet. Nothing is signed or sent until you
          approve it in your wallet.
        </p>

        <div className="watch-form" style={{ marginTop: 18 }}>
          <input
            value={authority}
            onChange={(event) => setAuthority(event.target.value.trim())}
            placeholder="Phoenix authority"
            aria-label="Phoenix authority"
            spellCheck={false}
          />
          <button
            type="button"
            className="button secondary"
            onClick={() => void load(authority)}
            disabled={loading}
          >
            {loading ? "Loading…" : "Load live state"}
          </button>
          {publicKey ? (
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                const next = publicKey.toBase58();
                setAuthority(next);
                void load(next);
              }}
            >
              Use connected wallet
            </button>
          ) : null}
        </div>

        <div className="chips" style={{ marginTop: 12 }}>
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              setAuthority(DEMO_REDUCE);
              setKind("reduce");
              void load(DEMO_REDUCE);
            }}
          >
            Demo · reduce-only SOL short
          </button>
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              setAuthority(DEMO_DEPOSIT);
              setKind("add_collateral");
              void load(DEMO_DEPOSIT);
            }}
          >
            Demo · USDC deposit
          </button>
        </div>

        {loadError ? <p className="bad">{loadError}</p> : null}
        {!loadError && !portfolio && loading ? (
          <div className="skeleton" />
        ) : null}

        {portfolio ? (
          <>
            <div className="metrics" style={{ marginTop: 18 }}>
              <label>
                Health
                <b>{pct(portfolio.portfolio.healthPct)}</b>
              </label>
              <label>
                Risk tier
                <b>{portfolio.portfolio.riskTierLabel}</b>
              </label>
              <label>
                Buffer
                <b>{usd(portfolio.portfolio.bufferUsd)}</b>
              </label>
              <label>
                Primary
                <b>
                  {primary
                    ? `${primary.symbol} ${primary.side} ${primary.sizeBase.toLocaleString(
                        undefined,
                        {
                          maximumFractionDigits: 4,
                        },
                      )}`
                    : "—"}
                </b>
              </label>
              <label>
                Liq price
                <b>
                  {primary?.liqPrice ? usd(primary.liqPrice) : "not computed"}
                </b>
              </label>
            </div>

            <div className="chips" style={{ margin: "18px 0 8px" }}>
              <button
                type="button"
                className={kind === "reduce" ? "" : "button secondary"}
                onClick={() => setKind("reduce")}
              >
                Reduce position
              </button>
              <button
                type="button"
                className={kind === "add_collateral" ? "" : "button secondary"}
                onClick={() => setKind("add_collateral")}
              >
                Add USDC collateral
              </button>
            </div>

            {kind === "reduce" ? (
              <div className="rescue-grid">
                <div
                  className={reduceOption?.feasible ? "recommended" : undefined}
                >
                  <span>Reduce {primary?.symbol ?? "position"}</span>
                  <strong>{pct(closeFraction)}</strong>
                  <small>
                    {reduceOption?.feasible
                      ? `Minimum plan ${pct(reduceOption.closeFraction ?? 0)} · after health ${pct(reduceOption.newHealthPct)}`
                      : (reduceOption?.reason ??
                        "A live position is required to reduce.")}
                  </small>
                  <input
                    type="range"
                    min={1}
                    max={100}
                    value={Math.round(closeFraction * 100)}
                    onChange={(event) =>
                      setCloseFraction(Number(event.target.value) / 100)
                    }
                    aria-label="Close fraction"
                    style={{ width: "100%", marginTop: 12 }}
                  />
                  <small>
                    Reduce-only IOC market order for{" "}
                    {primary
                      ? `${(primary.sizeBase * closeFraction).toFixed(4)} ${primary.symbol}`
                      : "the selected position"}
                    .
                  </small>
                </div>
                <div>
                  <span>Plan comparison</span>
                  <strong>{pct(reduceOption?.newHealthPct)}</strong>
                  <small>
                    Liq price {usd(portfolio.rescue.currentLiqPrice)} →{" "}
                    {usd(reduceOption?.newLiqPrice)} · prob{" "}
                    {pct(portfolio.rescue.currentProb)} →{" "}
                    {pct(reduceOption?.newProb)}
                  </small>
                </div>
              </div>
            ) : (
              <div className="rescue-grid">
                <div
                  className={addOption?.feasible ? "recommended" : undefined}
                >
                  <span>Add USDC collateral</span>
                  <strong>{usd(addAmount)}</strong>
                  <small>
                    {addOption?.feasible
                      ? `Minimum plan ${usd(addOption.amountUsdc ?? 0)} · after health ${pct(addOption.newHealthPct)}`
                      : (addOption?.reason ??
                        "Enter an amount to simulate a deposit.")}
                  </small>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    step={1}
                    value={addAmount}
                    onChange={(event) =>
                      setAddAmount(Number(event.target.value))
                    }
                    aria-label="Deposit amount in USDC"
                    style={{ width: "100%", marginTop: 12 }}
                  />
                  <small>
                    Simulating against {shortKey(authority)}. The wallet needs
                    USDC in its associated token account for the real transfer.
                  </small>
                </div>
                <div>
                  <span>Plan comparison</span>
                  <strong>{pct(addOption?.newHealthPct)}</strong>
                  <small>
                    Liq price {usd(portfolio.rescue.currentLiqPrice)} →{" "}
                    {usd(addOption?.newLiqPrice)} · prob{" "}
                    {pct(portfolio.rescue.currentProb)} →{" "}
                    {pct(addOption?.newProb)}
                  </small>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => void build()}
              disabled={building || (kind === "reduce" && !primary)}
            >
              {building ? "Building + simulating…" : "Build + simulate"}
            </button>
            <p className="note">
              Simulation runs <code>simulateTransaction</code> with signature
              verification off and a replaced blockhash. It never signs or
              broadcasts.
            </p>
          </>
        ) : null}

        {buildError ? <p className="bad">{buildError}</p> : null}

        {result ? (
          <div className="sim-result">
            <div className="panel-head">
              <h2>
                {result.kind === "reduce"
                  ? "Reduce-only order"
                  : "USDC deposit"}
              </h2>
              <span className="tag simulation">SIMULATED</span>
            </div>
            <div className="metrics">
              <label>
                Instruction count
                <b>{result.instructions.length}</b>
              </label>
              <label>
                {result.kind === "reduce" ? "Close fraction" : "Amount"}
                <b>
                  {result.kind === "reduce"
                    ? pct(result.closeFraction)
                    : usd(result.amountUsdc)}
                </b>
              </label>
              <label>
                Compute units
                <b>
                  {result.simulation.unitsConsumed?.toLocaleString() ?? "—"}
                </b>
              </label>
              <label>
                Fee payer SOL
                <b>
                  {result.simulation.feePayerLamports === null
                    ? "—"
                    : (
                        result.simulation.feePayerLamports / 1_000_000_000
                      ).toFixed(4)}
                </b>
              </label>
            </div>

            <p
              className={simulationSucceeded ? "ok" : "bad"}
              style={{ textAlign: "left", marginTop: 16 }}
            >
              {simulationSucceeded
                ? "Mainnet simulation succeeded. The exact instructions below would be signed next."
                : "Mainnet simulation rejected the transaction. Nothing was signed or sent."}
            </p>
            {!simulationSucceeded ? (
              <p className="note break">
                Raw error: {JSON.stringify(result.simulation.err)}
              </p>
            ) : null}

            <ul className="instruction-list">
              {result.instructions.map((instruction, index) => (
                <li key={`${instruction.programId}-${index}`}>
                  <code>{shortKey(instruction.programId)}</code>{" "}
                  <span>
                    {instruction.accountCount} accounts ·{" "}
                    {instruction.dataLength} data bytes
                  </span>
                </li>
              ))}
            </ul>

            <details>
              <summary>Simulation logs</summary>
              <pre className="logs">
                {result.simulation.logs.join("\n") || "No logs returned."}
              </pre>
            </details>

            <div style={{ marginTop: 18 }}>
              {signature ? (
                <p className="ok" style={{ textAlign: "left" }}>
                  Sent:{" "}
                  <a
                    href={`https://solscan.io/tx/${signature}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {shortKey(signature)}
                  </a>{" "}
                  (real mainnet transaction)
                </p>
              ) : (
                <>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={confirmedSend}
                      onChange={(event) =>
                        setConfirmedSend(event.target.checked)
                      }
                    />{" "}
                    I understand this signs and sends a real mainnet transaction
                    from my wallet.
                  </label>
                  <button
                    type="button"
                    disabled={
                      !simulationSucceeded ||
                      !walletMatches ||
                      !signTransaction ||
                      !confirmedSend ||
                      signing
                    }
                    onClick={() => void signAndSend()}
                  >
                    {signing
                      ? "Waiting for wallet…"
                      : "Sign & send with wallet"}
                  </button>
                  {!walletMatches ? (
                    <p className="note">
                      Connect the wallet that owns{" "}
                      <code>{shortKey(result.authority)}</code> to sign. In
                      zero-funds mode, keep this simulated.
                    </p>
                  ) : null}
                </>
              )}
            </div>
          </div>
        ) : null}
      </section>

      <footer>
        Simulated amounts are estimates from Phoenix&apos;s published risk
        factors and the current account snapshot. They exclude fees, funding and
        price jumps, and are not financial advice.
      </footer>
    </main>
  );
}

export default function Rescue(): JSX.Element {
  return (
    <Suspense
      fallback={<main className="panel centered">Loading rescue…</main>}
    >
      <RescueFlow />
    </Suspense>
  );
}
