# Lifeline progress

- Phase 0: pnpm workspace and environment template complete. `pnpm probe <pubkey>` reads the public Phoenix trader-state endpoint; a real demo authority is still needed.
- Phase 0.5: MODE A selected from Phoenix’s documented delegated-order and Hawkeye CPI interfaces. The local environment has no Anchor/Solana/LiteSVM binaries, so executable fork proof remains a release gate.
- Phase 1: core risk primitives and four unit tests complete; `pnpm test` passes.
- Phase 2: mobile-first Next dashboard, watch/demo state, stress panel, rescue handoff, replay and receipts placeholders complete; production build passes.
- Step 1 (real data): dashboard now loads live Phoenix trader state, paginated open positions, derived mark prices and 1-minute candles; accounts with open positions are re-verified at runtime as Watch examples. LIVE only appears when a real response is <15s old; `?demo=1` reads a saved real snapshot and shows RECORDED. Verified a live API response for `DuyJffWSmNtaauW2UDiULLUeT1J57UQWphUoZCwvvDdm` (health 0.88, 70+ positions) through `pnpm --filter @lifeline/web start`.
- Step 2 (risk math): account health, per-position distance, barrier-touch 15-minute probability, binary-search liquidation price, stress recompute using Phoenix risk factors and authoritative margin ratios, and the rescue solver are unit-tested. `pnpm test` = 24 passed; `pnpm --filter @lifeline/web build` = success.
- Phase 3–6: live Phoenix transaction, Telegram delivery, historical replay data and Guardian CPI implementation require the listed human credentials/toolchain. Guardian is intentionally disabled rather than overstated.
