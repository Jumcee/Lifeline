# Lifeline progress

- Phase 0: pnpm workspace and environment template complete. `pnpm probe <pubkey>` reads the public Phoenix trader-state endpoint; a real demo authority is still needed.
- Phase 0.5: MODE A selected from Phoenix’s documented delegated-order and Hawkeye CPI interfaces. The local environment has no Anchor/Solana/LiteSVM binaries, so executable fork proof remains a release gate.
- Phase 1: core risk primitives and four unit tests complete; `pnpm test` passes.
- Phase 2: mobile-first Next dashboard, watch/demo state, stress panel, rescue handoff, replay and receipts placeholders complete; production build passes.
- Phase 3–6: live Phoenix transaction, Telegram delivery, historical replay data and Guardian CPI implementation require the listed human credentials/toolchain. Guardian is intentionally disabled rather than overstated.
