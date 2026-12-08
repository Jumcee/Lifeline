# Lifeline

**Know before you’re liquidated. Know what to do. Act in one signed transaction.**

Lifeline is a non-custodial risk layer for Phoenix perpetuals on Solana. It turns a public Phoenix position into live account health, liquidation distance, a volatility-based 15-minute liquidation estimate, and ranked collateral / reduce-only rescue plans. Alerts flow through a keeper and Telegram once a chat is linked; the rescue transaction is built and simulated, then signed by the trader.

Built during the Solana hackathon. Unaudited. Tested with real Phoenix data where stated below; every simulated or recorded result is labelled.

**Live demo:** not yet public. Vercel authentication is an outstanding human gate; the local production build passes. The repository, recorded demo and local run instructions are usable without a deployed URL.

## What is real, and what is simulated

| Capability                                          | Status                                              | Evidence                                                                                                                                                                                            |
| --------------------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live Phoenix account data                           | **Real**                                            | Public Phoenix REST endpoints; the dashboard only shows LIVE when a response is under 15 seconds old. Example authorities are verified live before they appear.                                     |
| Health, liquidation distance, 15-minute probability | **Real + model**                                    | Phoenix supplies margin and liquidation values; `packages/core` computes probability and severity. 28 unit tests.                                                                                   |
| Stress slider                                       | **Simulated**                                       | Local revaluation with Phoenix risk factors; labelled `SIMULATION`. USDC-collateral accounts only.                                                                                                  |
| Rescue transaction                                  | **Built + mainnet-simulated**                       | Real Rise SDK instructions in an unsigned `VersionedTransaction`; `simulateTransaction` on mainnet succeeded with `err: null`. No signature or send was performed.                                  |
| Crash replay                                        | **Real candles, simulated position**                | Real Phoenix 1-minute SOL candles drive a clearly labelled hypothetical 10× long. The result is computed, not recorded from a live account.                                                         |
| Keeper + Telegram                                   | **Implemented; delivery gated on a human `/start`** | Signed policy API, persisted alert state, Telegram Bot API, `[SIMULATED PRICE]` demo path. 11 tests. No chat is linked yet, so real delivery is not claimed.                                        |
| Guardian                                            | **MODE C: receipts-only**                           | `lifeline_guardian` can register policies and record receipts. It has no Phoenix CPI, no `execute_deleverage` and no path to move funds. 7 Rust unit tests; SBF build + IDL pass. **Not deployed.** |
| Recorded demo                                       | **Recorded**                                        | A real Phoenix snapshot for `?demo=1`, always badged `RECORDED DATA`. Never mixed with live polling.                                                                                                |

## Why it matters

A trader usually finds out about liquidation after it happens. Lifeline answers three questions before that:

1. How healthy is the account right now, using Phoenix’s own margin values?
2. How likely is a liquidation in the next 15 minutes at current volatility?
3. What is the smallest fix: add USDC, or reduce the position?

Every rescue is non-custodial. Lifeline never holds funds and never signs for the trader.

## Risk model

Health is account-level:

```text
healthPct = clamp((effectiveCollateral − maintenanceMargin) / effectiveCollateral, 0, 1)
```

The 15-minute liquidation estimate is a driftless Brownian barrier-touch approximation:

```text
σ1m   = standard deviation of trailing 60 one-minute log returns
σ15m  = σ1m × √15
d     = |ln(liquidationPrice / markPrice)|
P     ≈ 2 × (1 − Φ(d / σ15m))
```

It excludes jumps, drift, funding changes, fees and execution effects, so it is an estimate, not a guarantee. Stress and rescue recomputation preserve Phoenix’s published maintenance/initial ratios and risk factors. The tested account’s local maintenance margin matched Phoenix exactly at **9.084857 USD**.

## Architecture

```text
Phoenix REST ──► packages/core ──► Next.js web (Watch / stress / rescue / replay)
                    │
                    ├──────────► apps/keeper (policies, hysteresis, Telegram)
                    │
                    └──────────► tests (Vitest, pure functions)

Trader wallet ──► /rescue ──► Rise SDK instructions ──► simulateTransaction
                                                   └─► user signs & sends (human gate)

lifeline_guardian (MODE C) ──► policy + receipt PDAs only
```

- `packages/core`: Phoenix client, health/severity, probability, stress, rescue solver, replay, rescue transaction builder, alert state machine.
- `apps/web`: mobile-first Next.js app. Routes: `/dashboard` (with stress controls), `/rescue`, `/replay`, `/guardian`, `/receipts`.
- `apps/keeper`: Fastify policy API, signed registration, one-time Telegram linking, 5-second watcher, persisted hysteresis state, labelled simulation.
- `programs/lifeline_guardian`: Anchor MODE C program. Policy lifecycle and immutable receipts. No trading CPI.

## Verified results

- **Live account load:** real Phoenix authority `DuyJffWSmNtaauW2UDiULLUeT1J57UQWphUoZCwvvDdm` loaded with 70+ positions and health ≈ 0.88.
- **Risk tests:** `pnpm test` = 28 core tests + 11 keeper tests, all passing.
- **Rescue simulation:** reduce-only SOL close for `TEY5zgBjT247DQ5n9EiHrLmHW6TZmxRFRqLqGf4FQNQ` → `err: null`, 131,094 CU. +$25 USDC deposit for `J7cQBzPGC68ePJj2NCS6uQdg5t9yLmQp4zvNmsCZNbrH` → `err: null`, 35,055 CU. Both are labelled SIMULATED; neither was signed or sent.
- **Replay:** 2026-12-04 21:30–23:30 UTC SOL, 121 real 1-minute candles, a −12.87% 15-minute drop, a hypothetical 10× long liquidated at 22:46 UTC, first WATCH 6 minutes earlier, and a +$1,617.05 rescue surviving at ~80% health.
- **Keeper simulation:** real Phoenix snapshot + synthetic shock produced a CRITICAL `[SIMULATED PRICE]` message with a working `/rescue?wallet=…` deep link. Telegram delivery was `sent:false` because no chat has sent `/start`; the rendered message is returned honestly.
- **Guardian build:** `cargo test` = 7 passed; `cargo fmt --check` clean; `anchor build` produced the SBF release and IDL. These are host/build checks, not a mainnet-fork CPI test. Nothing was deployed.

## Run locally

```bash
corepack enable
pnpm install
cp .env.example .env   # fill values locally; never commit .env
pnpm test              # core + keeper tests
pnpm dev               # web on http://localhost:3000
```

Keeper:

```bash
pnpm keeper:dev
pnpm keeper:simulate <PHOENIX_AUTHORITY> [shockPct] [walletUsdc]
```

The keeper exposes `POST /policies` (wallet-signed), `POST /link/telegram` (returns a one-time `/start <token>` command), `POST /simulate` (labelled synthetic shock) and `GET /healthz`. Link a real chat from a phone with:

```text
/start <token from POST /link/telegram>
```

Until that human step happens, the keeper reports `sent:false` with the rendered message and a reason.

Program (host tests only; no deployment):

```bash
cargo test --manifest-path programs/lifeline_guardian/Cargo.toml
cargo fmt --manifest-path programs/lifeline_guardian/Cargo.toml -- --check
anchor build           # SBF release + IDL; does not deploy
```

Useful URLs:

- `/` — landing, Watch form and live examples.
- `/dashboard?watch=<authority>` — real account view.
- `/dashboard?demo=1` — recorded real snapshot with a RECORDED badge.
- `/replay` — real-candle crash replay.
- `/rescue?wallet=<authority>` — build, simulate and user-sign a rescue.
- `/guardian` and `/receipts` — honest MODE C scope; no invented receipts.

## Configuration

Only variable names are documented here; values stay in the ignored `.env`.

```text
SOLANA_RPC_URL, PHOENIX_API_URL, PHOENIX_WS_URL
TELEGRAM_BOT_TOKEN, KEEPER_PUBLIC_URL, DATABASE_PATH, WEB_BASE_URL
NEXT_PUBLIC_SOLANA_RPC_URL, NEXT_PUBLIC_KEEPER_URL
NEXT_PUBLIC_LIFELINE_GUARDIAN_PROGRAM_ID (optional; no deployed program yet)
```

Keeper state is stored as an atomic JSON file at `${DATABASE_PATH}.json` because `better-sqlite3` is unavailable; the build spec explicitly allows the JSON fallback. Telegram chat IDs never leave the keeper.

## Guardian status

The shipped mode is **MODE C — receipts-only**. The program can:

- initialise, update, pause, resume, revoke and close an owner policy;
- record alert receipts signed by the allowlisted keeper;
- record user-signed rescue receipts;
- enforce bounds, expiry, duplicate-asset checks and monotonic sequence numbers.

It **cannot** trade, open or increase positions, reduce positions, withdraw collateral, or invoke Phoenix. There is no `execute_deleverage` instruction. The Anchor program ID in the repository is the placeholder `11111111111111111111111111111111`; no devnet or mainnet deployment exists.

MODE A/B are not claimed. Surfpool, LiteSVM and cloned Phoenix accounts are unavailable here, so the delegated-authority, health-read, reduce-only CPI, account-metas and post-condition questions remain unverified. See [decisions](docs/DECISIONS.md) and [human gates](docs/HUMAN_TODO.md).

## Security and honesty

- Non-custodial: Lifeline never holds funds. The program contains no token accounts.
- Rescue is user-signed. The UI enables sign/send only after a successful simulation; zero-funds mode intentionally stops before signing.
- Telegram delivery is not claimed until a real chat is linked.
- Recorded, stale and simulated states are visibly badged.
- Secrets are not in the working tree; a previously committed Telegram token and Helius key still require history removal and rotation. Do not reuse them. See [security](docs/SECURITY.md).
- Unaudited hackathon code. Use small amounts only. Not financial advice.

## Limitations

- Stress is first-order and USDC-collateral only; spot-collateral accounts show Phoenix’s liquidation price instead.
- The 15-minute probability is a model, not a liquidation guarantee.
- Replay uses a hypothetical position and real candles; it is not a live-account backtest.
- The keeper polls REST every 5 seconds rather than holding a WS subscription.
- Guardian is receipts-only and undeployed.
- Vercel deployment, phone testing, a real mainnet rescue and a live Telegram chat remain human gates; none is claimed as complete.

## Roadmap

- Deploy the web and keeper, then verify a real Telegram alert on a phone.
- Add a mainnet-fork spike and, only if every check passes, a bounded MODE B Guardian.
- Add more venues and mobile push notifications.

## Built during the hackathon

The monorepo, risk engine, dashboard, keeper, replay, receipt program, tests and documentation were created during the hackathon. Third-party projects used: Phoenix Rise SDK, Solana/Anchor, Next.js, React, Fastify, Vitest, Zod, wallet-adapter.
