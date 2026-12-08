# Decisions

## 2026-12-08 — Verified Phoenix API facts (live, public)

- The public REST base is `https://perp-api.phoenix.trade`. Market symbols are bare symbols such as `SOL`, `BTC`, `ETH`, not `SOL-PERP`; the spec's `SOL-PERP` example 404s on `/v1/candles/{symbol}`. All code uses the live symbols.
- `GET /v1/trader/state/{authority}` returns account-level `effectiveCollateral`, `maintenanceMargin`, `cancelMargin`, `initialMargin`, `unrealizedPnl`, `riskTier` and per-symbol `positionValue`, `initialMargin`, `maintenanceMargin`, `liquidationPrice`. These are Phoenix's own margin results, so display health and liquidation prices use them directly instead of re-deriving them.
- `GET /v1/users/{authority}/positions?traderPdaIndex=0&status=open&limit=50` returns size and entry price per open position; it paginates (max 50 per page). The client follows `nextCursor` up to six pages.
- `GET /v1/market/{symbol}/mark-price` and `GET /v1/candles/{symbol}?timeframe=1m` work without authentication. Candles are ascending and include trade and mark OHLC.
- `GET /v1/view/exchange/status` currently returns `active`, `runningState: "active"`, `gated: true`. Public reads are allowed while onboarding is gated.
- Real public authorities discovered from fills and re-verified live: `TEY5zgBjT247DQ5n9EiHrLmHW6TZmxRFRqLqGf4FQNQ`, `FHTzANYGxdGewxAwofJ6NKhUtEoPkXu4aBrE3hjeNGfp`, `DuyJffWSmNtaauW2UDiULLUeT1J57UQWphUoZCwvvDdm`, `J7cQBzPGC68ePJj2NCS6uQdg5t9yLmQp4zvNmsCZNbrH`.

## 2026-12-08 — Margin math adaptation (no funded wallet)

Phoenix's local `MarginMarketParamsStore`/`createMarginCalculator` path expects a Rise SDK trader resource kept current by the WS store. With zero funds and a short deadline, the shipped implementation uses the authoritative margin values Phoenix already computes per snapshot, then recomputes them locally only for the stress slider and rescue solver. The recompute preserves each position's live maintenance/initial-margin ratio and applies Phoenix's published risk factors (`maintenanceBps`, `backstopBps`, `highRiskBps`, `upnlBps`, `cancelOrderBps`). This reproduces the live maintenance margin exactly for the tested account (9.084857 USD live vs 9.084857 USD recomputed) and is labelled as a first-order stress model that excludes funding, fees and jumps.

The local liquidation search binary-searches the account mark for the selected symbol until the recomputed risk tier crosses into `liquidatable`, matching the approach in `https://docs.phoenix.trade/sdk/margin.md`. Per-position display liquidation prices still come from Phoenix, not from the local search.

## 2026-12-08 — Recorded demo snapshot

`apps/web/public/demo/recorded.json` is a real snapshot captured with `pnpm --filter @lifeline/core record` from a live public account. It is served only for `?demo=1` and always carries the RECORDED badge. It is never mixed with live polling.

## 2026-12-07 — Guardian MODE C (verified environment decision)

Phase 0.5 originally found no Anchor, Solana CLI, Surfpool or Cargo binaries. The environment now has `cargo 1.100`, `rustc 1.100`, `anchor 0.30.1` and `solana-cli 1.18.17`, but still no Surfpool, LiteSVM or cloned Phoenix accounts, so the delegated-order CPI spike cannot be executed. Per §6.2, the shipped mode remains **MODE C: receipts-only**. `lifeline_guardian` must not claim or expose automated deleveraging. Phoenix’s documented CPI interfaces are promising but are not test evidence.

The MODE C program now implements `init_policy`, `update_policy`, `pause`, `resume`, `revoke`, `close_policy`, `record_alert` and `record_rescue` with PDA receipts. It contains no Phoenix CPI, no `execute_deleverage` instruction and no token or lamport transfer other than rent. The program ID is the Anchor placeholder `11111111111111111111111111111111`; it has **not** been deployed to devnet or mainnet, and the UI must not display it as live. `cargo test` runs 7 host unit tests for bounds, duplicate assets, keeper requirements, expiry and receipt kinds; `cargo fmt --check` is clean. `anchor build` compiles the SBF release (296,560-byte `.so`) and generates the IDL/types; these are build artifacts, not a deployment.

The committed `Cargo.lock` deliberately pins several transitive crates (for example `proc-macro2 1.0.94`, `borsh 1.5.1`, `blake3 1.5.0`, `indexmap 2.7.0`, `hashbrown 0.15.5`, `jobserver 0.1.32`, `unicode-segmentation 1.12.0`) so the Solana 1.18.17 platform-tools toolchain can build the program. The lock file is kept at format version 3 for the same reason. IDL generation uses `nightly-2025-04-15`; this is a local build tool, not a deployment.

The seven Phase 0.5 questions remain open: (1) PDA delegation, (2) authority retention after delegation, (3) Phoenix CPI metas/program ID, (4) on-chain health read, (5) on-chain position read, (6) reduce-only packet fields, and (7) compute-unit/transaction-size cost. Without a fork or cloned-account test, none may be claimed as verified.

## 2026-12-07 — Integration fallback

The dashboard is designed to retain watch/demo mode and the pure risk engine when no funded registered Phoenix account, RPC key, or wallet is available. Rescue is deliberately user-signed and is never auto-sent.

## 2026-12-08 — Keeper transport, storage and simulation

- The keeper evaluates registered wallets by polling the verified Phoenix REST snapshot every 5 seconds (one evaluation at a time, capped at 50 policies) instead of holding a WS subscription. A failed fetch is retried on the next pass and never produces an alert or a recovered message; alert state is persisted only for real snapshots.
- `apps/keeper` uses a JSON-file fallback written atomically through `DATABASE_PATH` + `.json` because the spec allows it when `better-sqlite3` is unavailable. Policies, hysteresis state and Telegram chat bindings survive restarts, so a CRITICAL escalation is not sent twice after a restart.
- Policy registration and deletion require a wallet `signMessage` signature over text containing the authority and a numeric timestamp, rejected after 5 minutes or more than 60 seconds in the future. Telegram link tokens are one-time, expire after 10 minutes, and are consumed by the bot's `/start <token>` command.
- Telegram uses the raw Bot API with long polling, not a webhook or `grammy`. Without a linked chat the keeper still evaluates and renders the full message but reports `sent: false` and the reason; it never claims delivery.
- `pnpm keeper:simulate` loads a real Phoenix snapshot, applies a clearly labelled synthetic mark shock, then runs the same `revalueAccount` → `evaluatePortfolio` → `planRescue` path as the dashboard. The message always starts with `[SIMULATED PRICE]`; the endpoint never writes a price to Phoenix or signs a transaction.
