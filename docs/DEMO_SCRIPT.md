# Lifeline demo script

Target length: **2:00–2:30**. Screen capture plus a phone shot where available. Every simulated or recorded state must be visible on screen. Do not stage a fake transaction or a fake Telegram delivery.

## Pre-flight

1. `pnpm install && pnpm test` — expect 28 core and 11 keeper tests.
2. `pnpm dev` and open `http://localhost:3000` at 390 px.
3. If Telegram is linked: `pnpm keeper:dev`, generate a link token, send `/start <token>` from the phone, and confirm `/healthz` reports one linked policy. If it is not linked, show the rendered `[SIMULATED PRICE]` message and say delivery is pending.
4. Open `/replay` once to warm the candle request.
5. Keep `/guardian` and `/receipts` ready for the honesty segment.

## Timeline

| Time      | Shot                                                      | Narration                                                                                                                                                                                                                                                      |
| --------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00–0:15 | Close-up of a liquidation chart or the Lifeline headline  | “Traders usually find out they’re about to be liquidated after it happens. Lifeline tells you before — and shows the smallest fix.”                                                                                                                            |
| 0:15–0:35 | Phone at `/`, then a live example                         | “Watch any Phoenix address, no wallet needed. This is live Phoenix state, not a demo number.” Point at the LIVE badge and the real authority.                                                                                                                  |
| 0:35–0:55 | `/dashboard?watch=…` health gauge and position card       | “Health, liquidation distance, and a volatility-based chance of liquidation in the next 15 minutes. The margin values come from Phoenix itself.”                                                                                                               |
| 0:55–1:15 | Drag the stress slider to −12%                            | “Stress is a labelled simulation. It revalues the account with Phoenix risk factors and shows when it becomes liquidatable.” Point at the `SIMULATION` badge.                                                                                                  |
| 1:15–1:40 | `pnpm keeper:simulate <authority>` and phone notification | “The keeper runs the same evaluator. This is a synthetic shock, tagged `[SIMULATED PRICE]`.” If the phone is linked, show the alert arriving and tap the deep link. If not, show the rendered message and say “Telegram delivery is the remaining human gate.” |
| 1:40–2:00 | `/rescue?wallet=…` plan, simulation logs                  | “The rescue plan is recomputed, built with real Rise SDK instructions, and simulated on mainnet. No signature is sent automatically.” Point at `err: null` and the compute units. “Signing stays in the wallet; zero-funds mode stops here.”                   |
| 2:00–2:15 | `/replay`                                                 | “This is the crash proof: real Phoenix 1-minute candles, a labelled hypothetical 10× long. The first WATCH came six minutes before liquidation; a +$1,617.05 rescue would have survived at about 80% health.” Point at `REAL CANDLES · SIMULATED POSITION`.    |
| 2:15–2:25 | `/guardian`, then `/receipts`                             | “The Guardian ships as MODE C, receipts-only. It has no trading CPI and is not deployed. We do not claim autonomous deleveraging.”                                                                                                                             |
| 2:25–2:30 | Landing URL                                               | “Live Phoenix health, a real rescue simulation, and honest labels. Lifeline — know before liquidation.”                                                                                                                                                        |

## Labels to keep visible

- LIVE / STALE / RECORDED on data.
- SIMULATION on stress and replay results.
- `[SIMULATED PRICE]` on the keeper demo alert.
- SIMULATED on rescue output; “not signed, not sent”.
- MODE C and NOT DEPLOYED on Guardian pages.

## If something fails

- If Telegram is unlinked, show the returned message and say so. Never imply a delivery happened.
- If the rescue simulation fails, show the error and fall back to the recorded simulation in `docs/PROGRESS.md`, clearly labelled as previously simulated.
- If Phoenix is unreachable, use `/dashboard?demo=1` and keep the RECORDED badge visible.
- Do not show a real signed transaction unless one exists. In zero-funds mode it does not.

## Close

“Lifeline never holds funds. Every rescue is signed by the trader. The risk engine, keeper and replay run on real Phoenix data today; Guardian is honestly scoped to receipts-only until a mainnet-fork spike proves the trading CPI.”
