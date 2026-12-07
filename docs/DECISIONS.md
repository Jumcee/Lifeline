# Decisions

## 2026-12-07 — Guardian MODE A target

Phoenix’s official on-chain-program documentation exposes typed delegated market-order CPI contexts and `hawkeye::ViewMargin`, whose return data can be decoded on-chain. This supports a full health-gated Guardian design. We therefore target **MODE A**. The public docs do not replace an executable fork test of authority delegation, account metas, reduce-only flags, and compute; deployment and MODE-A marketing are gated on that test passing.

## 2026-12-07 — Integration fallback

The dashboard is designed to retain watch/demo mode and the pure risk engine when no funded registered Phoenix account, RPC key, or wallet is available. Rescue is deliberately user-signed and is never auto-sent.
