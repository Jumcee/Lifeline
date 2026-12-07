# Decisions

## 2026-12-07 — Guardian MODE C (verified environment decision)

Phase 0.5 WSL probe produced no executable path or version for Anchor, Solana CLI, Surfpool, or Cargo. Therefore no LiteSVM/Surfpool delegated-order CPI test can be run in this environment. Per §6.2, the shipped mode is **MODE C: receipts-only**. `lifeline_guardian` must not claim or expose automated deleveraging. Phoenix’s documented CPI interfaces are promising but are not test evidence.

## 2026-12-07 — Integration fallback

The dashboard is designed to retain watch/demo mode and the pure risk engine when no funded registered Phoenix account, RPC key, or wallet is available. Rescue is deliberately user-signed and is never auto-sent.
