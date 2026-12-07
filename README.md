# Lifeline

**Know before you’re liquidated. Know what to do. Act in one signed transaction.**

Lifeline is a non-custodial risk layer for Phoenix perpetuals on Solana. It turns a public Phoenix position into live account health, liquidation distance, and a volatility-based 15-minute liquidation estimate; then it ranks collateral and reduce-only rescue plans.

## What works today

- Mobile-first watch and recorded-demo dashboard with health, liquidation distance, stress testing, and clearly labelled simulation states.
- Pure, tested risk primitives: severity, barrier-touch probability, stale-state detection, stress, rescue ranking, alert hysteresis, and replay event detection.
- Keeper API skeleton with policy registration, Telegram-link token flow, and a clearly tagged simulated-alert endpoint.
- `lifeline_guardian` Anchor program scaffold with owner-controlled policy lifecycle and immutable alert/rescue receipt accounts.

## Guardian status

**MODE A is the implementation target, not yet a deployed claim.** Phoenix’s official Rust CPI documentation exposes delegated market-order contexts and Hawkeye margin reads, making a health-gated reduce-only Guardian feasible. The remaining requirement before activating or marketing MODE A is a passing LiteSVM/fork test of delegated authority, reduce-only flags, exact account metas, and post-condition checks. Until then the UI keeps Guardian activation disabled and Lifeline remains alert-and-rescue first.

## How it works

The liquidation estimate uses a driftless Brownian barrier-touch approximation:

`P(touch) ≈ 2(1 − Φ(|ln(liq / mark)| / (σ₁m √15)))`

It is an estimate, not a guarantee: it excludes jumps, drift, funding changes, and execution effects. All rescue transactions must be reviewed, simulated, and signed by the trader.

## Run locally

```bash
corepack enable
pnpm install
pnpm test
pnpm dev
pnpm probe <PHOENIX_AUTHORITY>
```

Copy `.env.example` to `.env` and provide secrets only through environment variables. See [human setup tasks](docs/HUMAN_TODO.md), [decisions](docs/DECISIONS.md), and [progress](docs/PROGRESS.md).

## Security and limitations

Lifeline never takes custody. The current Guardian scaffold has no trading CPI path; it cannot open, increase, reduce, or withdraw positions. The future MODE A program must only invoke Phoenix’s reduce-only delegated market-order CPI, with hard caps, cooldowns, health gates, and strict post-conditions. This is unaudited hackathon code; use tiny amounts only.

Stress testing currently operates on a simplified price shock and the replay requires a configured real Phoenix candle source before it displays outcomes. Watch mode is read-only. Nothing here is financial advice.

## Built during the hackathon

This repository’s Lifeline monorepo, risk engine, dashboard, keeper, receipt program scaffold, and documentation were created during the hackathon.

## Third-party

Phoenix Rise SDK and on-chain CPI interfaces, Solana/Anchor, Next.js, React, Fastify, Vitest, and Zod.
