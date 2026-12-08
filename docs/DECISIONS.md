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

Phase 0.5 WSL probe produced no executable path or version for Anchor, Solana CLI, Surfpool, or Cargo. Therefore no LiteSVM/Surfpool delegated-order CPI test can be run in this environment. Per §6.2, the shipped mode is **MODE C: receipts-only**. `lifeline_guardian` must not claim or expose automated deleveraging. Phoenix’s documented CPI interfaces are promising but are not test evidence.

## 2026-12-07 — Integration fallback

The dashboard is designed to retain watch/demo mode and the pure risk engine when no funded registered Phoenix account, RPC key, or wallet is available. Rescue is deliberately user-signed and is never auto-sent.
