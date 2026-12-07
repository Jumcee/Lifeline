# LIFELINE — Build Specification

> Hackathon: **Perps and Prediction Markets** (Solana Foundation). Submissions close **Tue Dec 8, 4:00pm ET**.
> This file is the single source of truth. Read ALL of it before writing code.
> Philosophy: **build less, prove more.** One problem solved properly. No feature that is not listed here.

---

## 0. INSTRUCTIONS TO THE CODING AGENT (READ FIRST)

You are building this project from start to finish, alone, under a hard deadline of roughly 24 hours. Follow these rules:

1. **Vertical slice first.** Get one real wallet address → real Phoenix position → real health number on screen BEFORE building anything else. Everything depends on this.
2. **No silent mocks.** All numbers on screen must come from real Phoenix data or from clearly labelled simulations. Anything simulated carries a visible `SIMULATION` badge.
3. **Verify, don't assume.** Section 3.3 lists API details that must be verified against the live docs/SDK in Phase 0. Docs index: `https://docs.phoenix.trade/llms.txt` (append `.md` to any doc page URL to get raw markdown). If a verified fact contradicts this spec, the live docs win; note the change in `docs/DECISIONS.md`.
4. **Cut order.** If behind schedule, cut in this order (last item cut first): P2 features → Telegram deep-link polish → replay multi-leverage table → Guardian mode downgrade (A→B→C per §6.2, never fake a mode) → rescue tx. NEVER cut: live health, liquidation price, stress slider, alert, rescue plan, demo reliability.
5. **Commit after every working step.** Keep `main` always runnable. Never leave the app broken for more than 15 minutes.
6. **Quality bar:** TypeScript strict, no `any` in core, unit tests for all math in `packages/core`, every UI state handled (loading, empty, error, stale-data).
7. **Never commit secrets.** Use `.env` files; commit `.env.example` only.
8. **Mobile first.** Judges include a mobile wallet (Solflare). The dashboard must be excellent at 390px width.
9. Keep a running log in `docs/PROGRESS.md` (what is done, what is verified, what is blocked). Keep it short.
10. When something needs a human (API key, funded wallet, bot token, deploy credentials) write it in `docs/HUMAN_TODO.md` and continue with a fallback instead of blocking.

---

## 1. PRODUCT ONE-PAGER

**Name:** Lifeline ("Lifeline")

**User:** A leveraged perpetuals trader on Phoenix (Solana) who cannot watch the screen 24/7.

**Problem:** Liquidations happen fast. Trading UIs show a static liquidation price but do not answer the questions that matter: *How likely am I to be liquidated in the next 15 minutes? How much time do I have? What exactly should I do, and what does it cost?* Traders who are asleep, on mobile, or in another app find out after the position is gone.

**Promise:** *"You'll know before you're liquidated, you'll know exactly what to do, and you can do it in one tap."*

**Solution (5 capabilities, nothing else):**
1. **Live Position Health** — real-time risk tier, buffer, liquidation price, distance, and *probability of liquidation in the next 15 minutes* (volatility-aware).
2. **Stress Test** — slider: "what if SOL moves −X% right now?" → recomputed health/liq outcome using Phoenix's own margin math.
3. **Alert** — Telegram message when risk crosses user-set thresholds (with hysteresis, no spam), containing the recommended rescue plan and a deep link.
4. **One-tap Rescue** — compute the *minimum* USDC top-up OR minimum size reduction that restores a safe buffer; user signs ONE transaction from their wallet. Non-custodial. Lifeline never holds funds.
5. **Guardian (opt-in, on-chain)** — an Anchor program that becomes the account's trade-only position authority and can ONLY reduce a position (reduce-only, capped, cooldown, health-gated, post-condition-checked, owner-revocable). Non-custodial; cannot withdraw or open trades. See §6.

**Proof (what makes it win):**
- **Crash Replay:** replays a *real* historical sharp drop from Phoenix price history through the exact same risk engine used live, showing alert lead time and whether the rescue would have saved a (clearly labelled simulated) position.
- **On-chain receipts + Guardian log:** every alert, rescue and Guardian action is written on-chain (slot, pre/post health, size reduced), so lead time and protection are publicly verifiable against Phoenix liquidation fills.

**Why Solana:** sub-second slots and cheap transactions make *act-in-the-window* rescue possible; Phoenix exposes public trader-state streams so monitoring any account is trivial and cheap; receipts cost fractions of a cent.

**Non-goals (do NOT build):** new perp DEX, token, copy trading, AI chat, multi-venue, auto-trading bots, portfolio analytics, social features, custody.

---

## 2. HACKATHON REQUIREMENTS → HOW WE SATISFY THEM

Source: `https://hackathons.solana.com/hackathons/perps-and-prediction-markets`

| Requirement / judging signal | How Lifeline satisfies it |
|---|---|
| Build a perps or prediction-market product people would actually use | Risk tooling for Phoenix perp traders (fits "risk dashboards", "liquidations", "mobile trading") |
| "Pick one wedge and make it excellent" | Single wedge: *avoid liquidation* |
| Real user and problem | Perp traders; evidence widget shows real recent liquidation fills on Phoenix (§8.6) |
| Working end-to-end demo | Wallet/Address → health → stress → Telegram alert → signed rescue tx → explorer link |
| Reason it belongs on Solana | Public trader-state stream, fast finality for rescue, composable on-chain Guardian program with cheap receipts |
| Quality of execution | Tested core math, polished mobile-first UI, all states handled, deployed live |
| Work built during hackathon is what is scored | Fresh repo; README has "Built during the hackathon" section listing everything |
| Include ≥1 link (GitHub / live demo / video) | Provide ALL THREE |
| Open-source components must be disclosed | README "Third-party" section (Phoenix Rise SDK, wallet-adapter, etc.) |
| One submission per team; edits allowed until close | Submit early, then polish |
| Judges: World, Phoenix, Solflare (main track) | Phoenix-native integration; Solflare-compatible mobile wallet flow |
| Optional infra | Free Helius / OrbitFlare RPC plans exist; mention in README if used |

Sponsor bounty (pm-AMM) is **out of scope** (needs on-chain traction in prediction markets). Do not chase it.

---

## 3. PLATFORM FACTS (Phoenix)

### 3.1 Verified from Phoenix docs (checked while writing this spec)

- REST: `https://perp-api.phoenix.trade` — WebSocket: `wss://perp-api.phoenix.trade/v1/ws`
- TypeScript SDK: `@ellipsis-labs/rise` (Rust: `phoenix-rise`). Key symbols: `createPhoenixClient`, `createTraderStateStore`, `MarginMarketParamsStore`, `createMarginCalculator`, `client.exchange.ready()`, `client.marketData()`, `client.api.traders().getTraderStateSnapshot(authority,{traderPdaIndex})`, `client.rpc.hawkeye.viewMargin(...)`, `client.rpc.hawkeye.viewLiquidationPrice(...)`, `client.ixs.buildDepositIxs(...)`, `client.ixs.placeMarketOrder(...)`, `client.orderPackets.buildMarketOrderPacket(...)`.
- Client creation:
  ```ts
  const client = createPhoenixClient({
    apiUrl: "https://perp-api.phoenix.trade",
    rpcUrl: RPC_URL,
    ws: { connectMode: "eager" },
    exchangeMetadata: { stream: true },
  });
  ```
- **Trader-state WebSocket is addressed by public wallet pubkey** (`channel: "traderState", authority, traderPdaIndex: 0`) → we can monitor any address, no login needed. Returns cross account (`subaccountIndex 0`) + isolated subaccounts (>0). Snapshot then deltas.
- Other WS channels: `marketStatsV2` (markPrice, oraclePrice, funding), `allMids`, `l2Book`, `fills` (fill records include `instructionType`, e.g. `"LiquidateViaMarketOrder"`), `candles` (timeframes `1s,5s,1m,5m,15m,30m,1h,4h,1d`), `exchange` (status/maintenance/params).
- **Risk tiers:** 0 Low Risk (eff. collateral ≥ initial margin) · 1 At Risk · 2 Cancellable (≤ cancel margin) · 3 Liquidatable (< maintenance margin) · 4 BackstopLiquidatable · 5 High Risk (ADL eligible).
- **Local margin:** `MarginMarketParamsStore({client: client.api}).getCalculator()` + `resource.marginInputs()` → `calculator.computeTraderMarginFromInputs(inputs)`. Per-subaccount: `computeSubaccountMarginFromInputs`. Result exposes `margin.riskTier`, maintenance margin, etc.
- **Local liquidation-price estimate** = binary search on mark price until `riskTier` ∈ {`liquidatable`,`backstopLiquidatable`,`highRisk`}. Phoenix docs give a full reference implementation in `https://docs.phoenix.trade/sdk/margin.md` — **copy that approach**. It supports **quote (USDC) collateral only**; for accounts holding SOL/spot collateral it throws → use **Hawkeye** (`viewLiquidationPrice`) instead (authoritative on-chain simulation).
- **Deposit USDC:** `client.ixs.buildDepositIxs({authority, traderPdaIndex, traderSubaccountIndex, amount})` returns `.instructions` (3 ixs: create ATA if needed, convert via Ember, deposit). `1 USDC = 1_000_000n`. Withdrawals are health-checked.
- **Reduce position:** build an opposite-side market order (`buildMarketOrderPacket` + `placeMarketOrder`). Check `https://docs.phoenix.trade/sdk/orders.md` for the **reduce-only** flag/semantics and USE IT.
- Account must be registered/activated on Phoenix before it has state (`https://docs.phoenix.trade/sdk/register.md`). Exchange snapshot has a `gated` flag.
- `GET /v1/trader/state/{authority}`, `GET /v1/users/{pubkey}/liquidation-history`, `GET /v1/candles/{symbol}`, `GET /v1/prices/{symbol}/history`, market fills endpoint, and `GET /v1/traders/{pk}/notifications` exist.

### 3.2 Positioning check (do in Phase 0, 15 min)
Phoenix has a notifications endpoint. Call it for a funded test wallet and read what it covers. In the README and pitch, differentiate honestly: Lifeline adds **probabilistic time-aware warning, ranked rescue plans with exact cost, off-platform delivery, one-tap signed fix, replay proof, and verifiable receipts**. Do not claim Phoenix has no alerting unless verified.

### 3.3 VERIFY IN PHASE 0 (write results into `docs/DECISIONS.md`)
1. Does the Rise SDK run in **both Node and browser**? Which Solana library do returned instructions use (`@solana/web3.js` v1 vs `@solana/kit`)? Write a thin adapter `packages/core/src/solana-adapter.ts` so the wallet-adapter (web3.js v1 `VersionedTransaction`) can sign them.
2. Is public (unauthenticated) read of trader state allowed for arbitrary pubkeys via both REST snapshot and WS? (Expected yes.)
3. Exact shape of `marginInputs()` and of `margin.riskTier` strings.
4. Reduce-only order flag name; min order size; how to compute `baseUnits` from a fraction of current position.
5. Which candle timeframes/limits `GET /v1/candles/{symbol}` supports and how far back history goes (needed for Replay).
6. Whether market fills endpoint supports filtering/paging enough to count `LiquidateViaMarketOrder` fills for the last 24h (needed for §8.6; if not feasible cheaply, drop that widget).
7. Whether the account used for the demo is allowed to trade/deposit (gating, region, invite). If blocked → use the fallbacks in §15.
8. Which RPC to use: any reliable Solana mainnet RPC (Helius/OrbitFlare free plans are available for participants but require signup steps; public RPC is OK only for light use).

---

## 4. ARCHITECTURE & REPO LAYOUT

Monorepo (pnpm workspaces), TypeScript everywhere except the Anchor program.

```
lifeline/
├─ README.md
├─ docs/
│  ├─ DECISIONS.md        # verified facts, deviations
│  ├─ PROGRESS.md
│  ├─ HUMAN_TODO.md
│  └─ DEMO_SCRIPT.md
├─ packages/
│  └─ core/               # PURE TS, no UI. Shared by web + keeper + replay
│     ├─ src/
│     │  ├─ types.ts
│     │  ├─ phoenix.ts         # client factory, trader state helpers
│     │  ├─ health.ts          # health metrics + risk levels
│     │  ├─ liquidation.ts     # liq price (local search + Hawkeye fallback)
│     │  ├─ probability.ts     # volatility + touch probability
│     │  ├─ stress.ts          # shock simulation
│     │  ├─ rescue.ts          # minimum top-up / minimum reduction solvers
│     │  ├─ alerts.ts          # thresholds, hysteresis, dedupe state machine
│     │  ├─ replay.ts          # historical replay engine (uses health+rescue)
│     │  └─ solana-adapter.ts
│     └─ test/                 # vitest
├─ apps/
│  ├─ web/                # Next.js (App Router) + Tailwind
│  └─ keeper/             # Node service: watcher + Telegram + policy API
└─ programs/
   └─ lifeline_guardian/    # Anchor program (+ tests)
```

Data flow:
```
Phoenix WS (traderState, marketStatsV2, candles)
        │
   packages/core  ──►  apps/web (browser: live dashboard, stress, rescue tx, replay)
        │
        └────────►  apps/keeper (24/7 watcher) ──► Telegram Bot API
                              └──► lifeline_guardian.record_alert (on-chain)
Web "Rescue" page ──► wallet signs deposit/reduce tx ──► Phoenix
                 └──► lifeline_guardian.record_rescue (optional, same or follow-up tx)
```

Stack choices (do not deviate without writing a reason):
- Web: Next.js 14+ App Router, TypeScript strict, Tailwind, `@solana/wallet-adapter-react` + Phantom, Solflare, Backpack adapters, Recharts for charts, Zustand for state.
- Keeper: Node 20, Fastify (policy API), `better-sqlite3` (policies/alert state; JSON-file fallback), Telegram via long polling (`grammy` or raw fetch; no webhook needed).
- Core: vitest, zod for runtime validation of external API payloads.
- Program: Anchor (latest stable), tests with the Anchor test framework or LiteSVM.

---

## 5. CORE ENGINE SPEC (`packages/core`)

### 5.1 Types (minimum)
```ts
type Severity = "OK" | "WATCH" | "WARNING" | "CRITICAL";

interface PositionHealth {
  authority: string; subaccountIndex: number; symbol: string;
  side: "long" | "short"; sizeBase: number;
  entryPrice?: number; markPrice: number; liqPrice: number | null;
  distanceToLiqPct: number | null;        // |mark-liq|/mark
  effectiveCollateralUsd: number;
  maintenanceMarginUsd: number;
  bufferUsd: number;                      // effCollateral - maintenance
  healthPct: number;                      // bufferUsd / effCollateral, clamp 0..1
  riskTier: 0|1|2|3|4|5;
  liqProb15m: number | null;              // 0..1, see 5.3
  severity: Severity;
  collateralKind: "usdc" | "spot";        // spot => Hawkeye path, stress disabled
  computedAtSlot: number; computedAtMs: number; stale: boolean;
}
```

### 5.2 Health & severity
- `healthPct = clamp((effectiveCollateral − maintenanceMargin) / effectiveCollateral, 0, 1)`.
- Account-level (cross) health is the headline; per-position liquidation price shown per symbol.
- **Severity rules** (defaults, user-configurable in the keeper policy):
  - `CRITICAL`: riskTier ≥ 2, OR `liqProb15m ≥ 35%`, OR `distanceToLiqPct ≤ 5%`
  - `WARNING`: `liqProb15m ≥ 15%` OR `distanceToLiqPct ≤ 10%` OR `healthPct ≤ 20%`
  - `WATCH`: `liqProb15m ≥ 5%` OR `distanceToLiqPct ≤ 20%` OR `healthPct ≤ 35%`
  - else `OK`
- `stale = true` if the last trader-state/market update is older than 15 s → UI shows "DATA STALE" and keeper does not emit "recovered" messages from stale data.

### 5.3 Liquidation probability (the "deep understanding" feature)
Driftless Brownian motion barrier-touch approximation:
- `σ1m` = standard deviation of 1-minute log returns over the trailing 60 minutes (use 1m candles; fall back to 5m scaled by √5).
- Horizon `T = 15` minutes → `σT = σ1m · √T`.
- Barrier distance `d = |ln(liqPrice / markPrice)|`.
- `P(touch within T) ≈ 2 · (1 − Φ(d / σT))`, where Φ is the standard normal CDF. Clamp to [0,1]; if `d = 0` → 1.
- Label in UI: **"Chance of liquidation in the next 15 min (volatility-based estimate)"**. Add an info tooltip stating the model and its limits (no drift, no jumps, no funding changes). Unit-test against known values (e.g. d/σT = 1 → ≈ 31.7%, d/σT = 2 → ≈ 4.6%).

### 5.4 Liquidation price
1. If account has only USDC collateral → local binary search using Phoenix margin calculator exactly as in `https://docs.phoenix.trade/sdk/margin.md` ("Cache-Backed Liquidation Estimates"). Extract into `liquidation.ts`.
2. If account has spot/SOL collateral → `client.rpc.hawkeye.viewLiquidationPrice(...)` and set `collateralKind:"spot"`; disable the stress slider with the notice "Stress test supports USDC-collateral accounts. Liquidation price shown is from Phoenix's on-chain simulation."
3. Cross-check test: for the demo wallet, local estimate vs Hawkeye must agree within a small tolerance; record result in `docs/DECISIONS.md`. If they disagree materially, prefer Hawkeye for display and say so.

### 5.5 Stress test (`stress.ts`)
`stress(inputs, {symbol | "ALL", shockPct})` → clone margin inputs with mark price(s) × (1+shock) → run Phoenix margin calc → return new `riskTier`, `healthPct`, `bufferUsd`, `wouldLiquidate: boolean`, `newLiqDistancePct`. Pure function, no network. UI slider range −30%…+30%, step 0.5%, plus preset chips (−5, −10, −20). "ALL" applies the same shock to every market (simple correlated-crash model; disclose it).

### 5.6 Rescue planner (`rescue.ts`)
Goal: restore **target safety** = `liqProb15m ≤ 5%` AND `distanceToLiqPct ≥ 25%` (configurable).
- **Option A — Add collateral:** find minimum `D` USDC (binary search, 6-decimal precision, upper bound = user's wallet USDC balance) so that recomputed state meets target. Output `{kind:"add_collateral", amountUsdc, newLiqPrice, newDistancePct, newProb}`.
- **Option B — Reduce position:** find minimum fraction `f ∈ (0,1]` of the position to close (market, reduce-only) to meet target. Output `{kind:"reduce", closeFraction, baseUnits, estimatedRealizedPnlNote, newLiqPrice,...}`. If reducing leaves dust below minimum order size, round up to full close.
- Return both, ranked by "cost to user" (A: capital locked; B: exposure lost). Mark the recommended one: if the wallet cannot afford A → B.
- Must call the SAME margin functions as health (no duplicated risk math).

### 5.7 Alert state machine (`alerts.ts`)
- Per (authority, symbol): states `OK → WATCH → WARNING → CRITICAL`.
- Escalation fires immediately. De-escalation requires the lower severity to hold for ≥ 60 s (hysteresis). Repeat reminders for the same severity at most every 10 min (CRITICAL: every 3 min, max 5).
- Emit events: `ESCALATED`, `RECOVERED`, `REMINDER`. Pure function with injected clock → unit-tested.

---

## 6. SMART CONTRACT SPEC (`programs/lifeline_guardian`)

### 6.1 What the contract is and why it is designed this way

**One sentence:** a *non-custodial, policy-enforced, health-gated, reduce-only auto-deleveraging guardian* for Phoenix accounts, plus a verifiable on-chain record of everything it does.

**The idea:** Phoenix lets a trader account set a separate `position_authority` that can trade but, per Phoenix docs, does **not** control collateral withdrawals (those stay with the user's authority wallet). Lifeline's program PDA becomes that position authority. The program's code exposes exactly ONE trading action: *reduce an existing position, reduce-only, inside limits the owner set, and only when the account is genuinely unhealthy.* Nobody (including us) can use the PDA to open or grow a position, trade arbitrarily, or withdraw funds, because the program contains no code path that does so.

**Why this is the right design (state this in README):**
- **Non-custodial:** the program holds no funds and has no token accounts. It cannot move collateral.
- **Trustless trigger:** liquidation protection should not depend on "trust our server". The contract itself checks Phoenix's own margin state before acting, and anyone may crank it (permissionless mode), so protection does not die if our keeper does.
- **Bounded worst case:** per-call and per-window caps, cooldown, slippage band, expiry, owner pause/revoke. The worst a bug or abuse can do is reduce a position the owner already authorised us to reduce, within caps.
- **Post-condition safety:** every execution must leave the account strictly less exposed and no less healthy, or the whole transaction reverts.
- **Why not auto top-up from a vault?** A vault means custody and a larger attack surface, and Phoenix deposits are signed by the trader authority. Collateral top-up therefore stays a one-tap user-signed action (§8.3). Do not build a vault.

### 6.2 FEASIBILITY SPIKE — Phase 0.5 (GO / NO-GO, do this immediately after Phase 0)

Several Phoenix on-chain facts are NOT verified yet. Resolve them with a spike (LiteSVM/Mollusk or Surfpool mainnet-fork against the real Phoenix program; docs: `https://docs.phoenix.trade/sdk/on-chain-programs.md` and `https://docs.phoenix.trade/sdk/litesvm-testing.md`). Write answers in `docs/DECISIONS.md`:

1. Can a program PDA be set as `position_authority` via `DelegateTrader`, and can it then sign `PlaceMarketOrder` via `invoke_signed` CPI?
2. Does the trader **authority** wallet keep the ability to trade/cancel/withdraw while a position authority is set? (Must be YES for safe revoke and normal use.)
3. Which Phoenix program ID and account metas does CPI need (use the `phoenix-rise` `ix` crate / CPI helpers; confirm it compiles for SBF with our Anchor version)?
4. Can the program obtain account health on-chain? Options in order of preference: (a) CPI to Phoenix **Hawkeye** view instruction (`viewMargin`) and read `get_return_data`; (b) deserialize the Phoenix trader account + market accounts directly using Phoenix's published types; (c) neither works.
5. Can the program read the position size/side per market on-chain (needed to compute a reduce-only order size and to assert the strict-decrease post-condition)?
6. How is reduce-only expressed in the market order packet, and what slippage/price-limit field exists?
7. Compute units and transaction size for deleverage with real accounts (will it need a larger CU limit and an address lookup table?).

**Decision tree (record the chosen MODE in `docs/DECISIONS.md`; README and UI may only claim what the chosen mode actually enforces):**
- **MODE A — Full Guardian (target):** 1–7 all work. Health gate verified on-chain.
- **MODE B — Bounded Guardian:** health cannot be read on-chain, but CPI + position read work. The keeper-supplied trigger is not trustless, so: allowlisted keeper only; strict caps/cooldown; post-condition strict-decrease still enforced; README states the trigger is keeper-attested and bounded.
- **MODE C — Receipts-only:** CPI is impossible. Ship `init_policy`, `record_alert`, `record_rescue`, `close_policy` and the receipt accounts only; rescue stays one-tap user-signed. State honestly that Lifeline does not auto-act on-chain.
Never silently fall back. Never write marketing copy for a mode that is not implemented.

### 6.3 Accounts

```rust
#[account]
pub struct Policy {                 // PDA: ["policy", owner, [pda_index], [subaccount_index]]
  pub version: u8,
  pub owner: Pubkey,                // trader authority wallet
  pub trader_pda_index: u8,
  pub subaccount_index: u8,
  pub trader_account: Pubkey,       // Phoenix trader account PDA (validated on init)
  pub status: u8,                   // 0 Active, 1 Paused, 2 Revoked
  pub mode: u8,                     // 0 Permissionless, 1 Allowlisted keeper
  pub keeper: Pubkey,               // used when mode == Allowlisted and for record_alert
  pub allowed_asset_ids: [u32; 8],  // Phoenix asset ids this policy may reduce
  pub allowed_count: u8,
  pub trigger_health_bps: u16,      // act when health <= this (default 1500 = 15%)
  pub target_health_bps: u16,       // stop reducing once health >= this (default 3000)
  pub max_reduce_bps_per_call: u16, // of current position, hard max 5000 (default 2500)
  pub window_slots: u64,            // rolling budget window (default ~ 1 hour of slots)
  pub window_budget_bps: u16,       // total bps of position reducible per window (default 7500)
  pub window_start_slot: u64,
  pub window_used_bps: u16,
  pub cooldown_slots: u64,          // min slots between executions (default ~ 20)
  pub last_exec_slot: u64,
  pub max_slippage_bps: u16,        // price band for the market order (default 150)
  pub expires_at: i64,              // unix ts; default now + 30 days; max 90 days
  pub next_seq: u64,
  pub created_at: i64,
  pub bump: u8,
}

#[account]
pub struct Receipt {                // PDA: ["receipt", policy, seq.to_le_bytes()]
  pub policy: Pubkey, pub owner: Pubkey, pub seq: u64,
  pub kind: u8,                     // 0 alert_warning, 1 alert_critical, 2 rescue_add_collateral,
                                    // 3 rescue_reduce_manual, 4 guardian_deleverage
  pub asset_id: u32,
  pub pre_health_bps: u16, pub post_health_bps: u16,      // 0 when not applicable
  pub pre_position_base_lots: i64, pub post_position_base_lots: i64,
  pub mark_price_e6: u64, pub amount_e6: u64,             // USDC added, or base lots reduced
  pub liq_prob_bps: u16,            // only for off-chain attested alerts
  pub slot: u64, pub ts: i64,
  pub executor: Pubkey,             // who cranked / signed
  pub ref_sig: [u8; 64],            // rescue tx signature if applicable
  pub bump: u8,
}
```
Use `InitSpace`, explicit space checks, and a `version` byte for future migration.

### 6.4 Instructions

| Instruction | Signer | Notes |
|---|---|---|
| `init_policy(params)` | owner | Validates all bounds (see 6.5). Verifies `trader_account` is the correct Phoenix PDA for (owner, indices) and is owned by the Phoenix program. |
| `update_policy(params)` | owner | Same validation. Resets window. Cannot change owner/indices. |
| `pause()` / `resume()` | owner | Pause blocks `execute_deleverage` immediately. |
| `revoke()` | owner | Sets `Revoked`. **Client MUST bundle** Phoenix `DelegateTrader` back to the owner (or another key) in the SAME transaction so the PDA no longer holds authority. Revoked policies can only be closed. |
| `close_policy()` | owner | Only if Revoked or Paused. Returns rent. Receipts remain as history (they are not closed). |
| `execute_deleverage(asset_id, reduce_bps)` | executor (permissionless in mode 0; keeper in mode 1) | The core instruction, see algorithm below. |
| `record_alert(kind, health_bps, liq_prob_bps, liq_distance_bps, mark_price_e6)` | `policy.keeper` | Off-chain attestation receipt (kinds 0–1 only). Rate limited by seq/cooldown. Keeper pays rent. |
| `record_rescue(kind, amount_e6, post_health_bps, mark_price_e6, ref_sig)` | owner | Receipt for a user-signed rescue (kinds 2–3 only). |

**`execute_deleverage` algorithm (every numbered check is a hard `require!`; any failure reverts everything):**
1. `policy.status == Active`, `now < expires_at`; caller allowed by `mode`.
2. `slot - last_exec_slot >= cooldown_slots`.
3. `asset_id` is in `allowed_asset_ids`; `0 < reduce_bps <= max_reduce_bps_per_call`.
4. Roll the window if `slot - window_start_slot > window_slots`; require `window_used_bps + reduce_bps <= window_budget_bps`.
5. **Pre-state:** read health (MODE A: Hawkeye CPI/return data or direct account read) → `pre_health_bps`, `pre_position`. Require `pre_position != 0` for `asset_id`.
6. **Gate:** require `pre_health_bps <= trigger_health_bps` (MODE A) and `pre_health_bps < target_health_bps`. (MODE B: gate is keeper-attested; still require position nonzero.)
7. **Size:** `reduce_lots = floor(|pre_position| * reduce_bps / 10_000)` rounded to lot size; if below minimum order size and `reduce_bps` would otherwise close >= 100% then use full close, else revert `ReduceTooSmall`. Side = opposite of position sign.
8. **CPI:** Phoenix market order, **reduce-only**, price band from `max_slippage_bps` against mark price, signer = Policy PDA via `invoke_signed` with seeds incl. bump. No other Phoenix instruction may ever be invoked.
9. **Post-state:** re-read. Require `|post_position| < |pre_position|` (strictly less exposure) AND `post_health_bps >= pre_health_bps` (not worse). Else revert `PostConditionFailed`.
10. Update `last_exec_slot`, `window_used_bps`, `next_seq`; create `Receipt{kind:4}` with pre/post values; emit `GuardianExecuted` event. Executor pays rent for the receipt.
11. Never transfer lamports other than rent, never touch token accounts, never invoke any program other than Phoenix (and the system program for the receipt).

### 6.5 Validation bounds (enforced in init/update)
`trigger_health_bps` in [500, 4000]; `target_health_bps` in (trigger, 8000]; `max_reduce_bps_per_call` in [100, 5000]; `window_budget_bps` in [max_reduce_bps_per_call, 10000]; `cooldown_slots` ≥ 10; `max_slippage_bps` in [10, 500]; `allowed_count` in [1, 8] with no duplicates; `expires_at` within (now, now+90d]; `keeper` non-default when mode == Allowlisted.

### 6.6 Security requirements (non-negotiable)
- Strict PDA derivation + stored bump; verify every account's owner (Phoenix accounts owned by the Phoenix program; constant program ID checked against exchange keys fetched in Phase 0.5); never trust `remaining_accounts` for authority decisions.
- Checked arithmetic everywhere; no `unwrap()` on user-influenced values; custom error enum with precise codes.
- No re-entrancy surface (no callbacks); CPI target program ID is a hard-coded constant, not an account the caller supplies.
- The PDA signs ONLY the reduce-only order CPI. Add a test that asserts the instruction list the program can emit contains only that.
- Upgrade authority: keep with the deployer during the hackathon and DISCLOSE it; if feasible after final testing, transfer to a multisig or make immutable and disclose which. Never claim "audited"; README says "unaudited, hackathon code, use small amounts".
- Write `docs/SECURITY.md`: threat model table (malicious keeper, malicious cranker, compromised owner key, Phoenix param change, oracle lag, slippage/sandwich, griefing via repeated tiny deleverages, stale accounts), mitigation per row, and known limitations.
- Compute budget: request explicit CU limit; use versioned transactions + address lookup table if required.

### 6.7 Tests (all must pass; mainnet-fork tests are the important ones)
- **Unit:** bounds validation; window rolling math; size/rounding; error codes.
- **Integration against the real Phoenix program (Surfpool fork or LiteSVM with cloned accounts):**
  - unhealthy account → `execute_deleverage` succeeds, exposure strictly decreases, health not worse, receipt correct
  - healthy account → rejected (`NotUnhealthy`)
  - cooldown, per-call cap, window budget, expiry, paused, revoked → each rejected
  - wrong asset, wrong keeper (mode 1), wrong owner → rejected
  - post-condition failure path (engineer a case where the order would not improve) → full revert
  - a policy for owner A cannot act on owner B's trader account
  - replaying the same transaction does not double-spend the window budget
  - `revoke` + `DelegateTrader` back leaves the owner able to trade and the PDA unable to
- **Property/fuzz:** for random `reduce_bps` and positions, absolute position never increases and never flips sign.
- **Receipts:** seq monotonic; non-owner/non-keeper rejected; invalid kinds rejected.
- Record a short terminal capture of the passing suite for the README.

### 6.8 Client & UX requirements for the contract
- **Enable Guard flow (one signed tx):** `[init_policy, Phoenix DelegateTrader(new_position_authority = Policy PDA)]` with a **Permissions panel** that states in plain language: *Can: reduce your SOL-PERP position by up to 25% per action, at most 75% per hour, only when health ≤ 15%, until <date>. Cannot: open or increase positions, trade anything else, or withdraw funds.* Show the PDA and Solscan links. If an existing position authority is set (e.g. an embedded wallet), warn and require explicit confirmation.
- **Revoke flow (one tx):** `[revoke, DelegateTrader(back to owner)]`.
- **Dry run:** a "Simulate Guard now" button that `simulateTransaction`s `execute_deleverage` against live state and shows what WOULD happen (or why it would be rejected). Great for demos.
- **Guard activity timeline:** reads receipts for the policy; each row shows pre→post health, size reduced, executor, slot, Solscan link.

### 6.9 Deploy
Mainnet-beta if funded (verify rent cost with `solana program deploy --dry-run`/size estimate); devnet only as a labelled fallback (Phoenix is mainnet, so mainnet is strongly preferred for a real demo). Demo only with a tiny position. Record program ID, IDL, and the deployment tx in `docs/DECISIONS.md`. Publish the IDL; verify the build if tooling allows (e.g. verifiable build) and say so.

**Fail-soft rule:** every other feature (health, stress, alerts, one-tap rescue, replay) works with no program at all. The Guardian is additive; its absence must never block alerts or rescue.

---

## 7. KEEPER SPEC (`apps/keeper`)

Responsibilities: watch registered wallets 24/7, evaluate with `packages/core`, send Telegram alerts, write on-chain alert receipts.

- **Policy API (Fastify):**
  - `POST /policies` body `{authority, thresholds?, telegramLinkToken?, signature, message, timestamp}` — verify wallet signature (`tweetnacl`) over a message that includes timestamp (reject if >5 min old). Upsert policy.
  - `GET /policies/:authority` · `DELETE /policies/:authority` (signed).
  - `POST /link/telegram` returns a one-time token; Telegram bot `/start <token>` binds `chat_id` to the authority.
  - `GET /healthz`, rate limit all routes.
- **Watcher:** one Phoenix WS connection; subscribe `traderState` per active policy (batch/cap at ~50 wallets), `marketStatsV2` for needed symbols, `candles 1m` for volatility. Recompute on every trader/market update, throttled to max 1 evaluation/sec per wallet.
- **Reconnect:** exponential backoff ≤ 15 s; on reconnect re-fetch snapshot via REST; never alert from stale state.
- **Telegram message format (concise):**
  ```
  🛡️ Lifeline — CRITICAL
  SOL-PERP long · 10.0x
  Mark $152.40 · Liq $138.10 (−9.4%)
  Chance of liquidation in 15 min: 38%
  Fix now → add $210 USDC  or  reduce 35%
  [Open rescue]  (deep link https://<web>/rescue?wallet=…&plan=add&amt=210)
  ```
  Recovery message: "✅ Back to safe: liq distance 27%". Include explorer link for the receipt when written.
- **Receipts:** on first CRITICAL escalation (and first WARNING per hour), call `record_alert`. Keeper wallet is a dedicated low-balance keypair (env `KEEPER_SECRET_KEY`), funded with ~0.05 SOL. It only signs receipt and `execute_deleverage` instructions; it has no authority over any user funds.
- **Guardian crank (MODE A/B only):** when severity is CRITICAL and the user has an Active policy, send `execute_deleverage` (with priority fee and compute budget) right after the Telegram alert; log the result and notify the user ("🛡️ Guardian reduced SOL-PERP by 25%: health 12% → 21%"). Because the instruction is permissionless in MODE A, document that anyone can crank it. If the crank fails, fall back to alert-only. Never crank when state is stale.
- **Demo helper:** `pnpm keeper:simulate` — feeds a synthetic price shock through the real evaluator + real Telegram, so the demo video can show an alert on command WITHOUT needing the market to crash. Telegram message must be tagged `[SIMULATED PRICE]` in this mode.
- Persist: policies + alert state in SQLite so restarts do not re-spam.

---

## 8. WEB APP SPEC (`apps/web`)

Design direction: dark, calm, trader-grade (think: aviation instrument panel, not casino). One accent color for danger (red→amber→green scale for severity). Large numerals, monospace for prices. Mobile first, 390px.

### 8.1 Pages
| Route | Purpose |
|---|---|
| `/` | Landing: one-sentence promise, "Connect wallet" and "Watch any address" inputs, live evidence widget (§8.6), link to Replay |
| `/dashboard` | Main health view (connected wallet or `?watch=<pubkey>`) |
| `/rescue` | Deep-link target from Telegram: shows plan, builds + simulates + signs the tx |
| `/replay` | Crash replay proof (§9) |
| `/receipts` | Public feed of on-chain receipts for a wallet (reads program accounts/events) |

### 8.2 Dashboard components
1. **HealthGauge** — semicircle, % health, severity color, risk-tier label (plain English: "Safe / At risk / Orders may be cancelled / Liquidatable…").
2. **PositionCard(s)** — symbol, side, size, entry (if available), mark, liq price, distance %, 15-min liquidation chance, leverage.
3. **LiqLadder** — vertical price ladder showing: current mark, liq price, WARNING/CRITICAL trigger prices, and a draggable stress marker linked to the slider.
4. **StressSlider** — −30…+30%, preset chips, instant recompute via `core/stress`. Output panel: "At −12%: Liquidatable ❌ / Safe ✅, buffer $X".
5. **RescuePlanner** — two cards (Add collateral $X · Reduce Y%) showing before→after liq price, distance, probability; primary button "Rescue now" → `/rescue` flow inline (modal on mobile).
6. **AlertSettings** — connect Telegram (deep link), thresholds (3 presets: Conservative / Balanced / Aggressive + advanced), "Send test alert" button.
7. **DataStatus** — WS connected/stale indicator + last update age + slot.
8. **GuardPanel** — enable / pause / revoke Guardian, parameters with safe presets, the plain-language Permissions panel, "Simulate Guard now" dry run, and the Guard activity timeline (§6.8).
9. **Disclaimer footer** — estimates only, not financial advice; unaudited hackathon code; non-custodial.

### 8.3 Rescue flow (`/rescue`)
1. Recompute plan from live state (never trust URL amounts blindly: URL carries *intent*, amounts are recomputed; show if they differ).
2. Show plain-language summary: "You will deposit 210.00 USDC into your Phoenix account. Your liquidation price moves from $138.10 to $121.40."
3. Build instructions with Rise SDK → versioned tx → **simulate** (`simulateTransaction`) → show result/errors.
4. Wallet signs & sends → confirm → poll trader state until health updates → show before/after + Solscan link.
5. Optional second step (same page): "Record rescue receipt on-chain" (`record_rescue`). Fail-soft.
6. Guardrails: amount cap = min(plan, wallet USDC balance, policy cap); explicit confirm checkbox; handle wallet-reject, insufficient SOL for fees, insufficient USDC, exchange in maintenance (check `exchange.runningState`), stale blockhash retry (once).

### 8.4 States to implement everywhere
Loading skeletons · "No Phoenix account found for this wallet" with link to register · "No open positions — nothing to protect" · RPC/WS error with retry · stale data banner · unsupported-collateral notice · exchange maintenance notice.

### 8.5 Demo/Watch mode
`/dashboard?watch=<any pubkey>` works with zero wallet connection (read-only, rescue disabled). `/dashboard?demo=1` uses a **recorded real snapshot** of a leveraged account (saved JSON in `apps/web/public/demo/`) with an unmistakable "RECORDED DATA" badge, so the app is never empty for judges. Include a small curated list of 1–3 real public addresses with open positions IF discoverable from fills (do not publish private info; public on-chain addresses only).

### 8.6 Evidence widget (optional, ≤ 1h, drop if §3.3-6 fails)
On `/`: "Real liquidations on Phoenix in the last 24h: N (≈ $X notional)" computed from market fills where `instructionType` is a liquidation instruction. Cache for 60 s. Label source and window.

---

## 9. CRASH REPLAY / PROOF SPEC (`/replay` + `core/replay.ts`)

Goal: produce evidence a judge can verify in 60 seconds.

1. **Event selection:** fetch SOL (and optionally BTC/ETH) price history at the finest available granularity for the last ~30 days. Auto-detect the **largest peak-to-trough drop within any 15-minute window**. Display: date, % drop. (Also allow picking from the top 5 events.)
2. **Simulated position:** long, entry = price 60 min before the event's trough start, leverage selectable {3x, 5x, 10x, 20x}, USDC collateral sized to $1,000. Maintenance margin factor and leverage tiers read from live Phoenix market config. Badge: `SIMULATED POSITION · REAL PRICES`.
3. **Engine:** step through candles chronologically calling the SAME `evaluateHealth()` / alert state machine used live (inject candle prices as mark). Record timestamps of first `WATCH`, `WARNING`, `CRITICAL`, and the first candle whose low touches the liq price.
4. **Outputs (per leverage):**
   - Alert lead times: seconds between WARNING/CRITICAL and liquidation touch (or "not liquidated").
   - **Counterfactual rescue:** at the CRITICAL timestamp apply the planner's Option A; re-run the remainder of the window; report `Survived ✅ / Still liquidated ❌` and the USDC cost.
   - Honest note when candle granularity limits timing accuracy.
   - **Guardian counterfactual:** also apply the Guardian policy (same pure `planDeleverage` logic in core, mirroring §6.4 steps 3–9) and report whether chunked reductions would have survived the window and what exposure was given up.
5. **UI:** price chart with markers (alert fired, rescue applied, liq price line, trough), results table, headline sentence: *"SOL fell X% in 15 min on <date>. A 10x long would have been liquidated at hh:mm:ss. Lifeline's CRITICAL alert fires Ns earlier; a $Z top-up would have survived."* — numbers computed, never hard-coded.
6. **Honesty rules:** state that it is a simulation on real prices; if a scenario is NOT saved by rescue, show it anyway. Credibility beats a perfect story.

---

## 10. BUILD PLAN (PHASES, ACCEPTANCE CRITERIA, CHECKPOINTS)

Target: finish before the deadline; run independent tracks in parallel (core+web, Guardian spike/program, keeper). Times are guidance; the acceptance criteria are what matter.

**Phase 0 — Setup & verification (≤ 1.5h)**
- Init monorepo, TS, lint, vitest. Resolve all §3.3 items; write `docs/DECISIONS.md`.
- ✅ Done when: a script `pnpm probe <pubkey>` prints real collateral, positions, risk tier, mark prices for a real Phoenix account (or documents the fallback if none accessible).

**Phase 0.5 — Guardian feasibility spike (≤ 3h, run in parallel with Phase 1, GO/NO-GO)**
- Execute §6.2 completely. Choose MODE A/B/C and write it down.
- ✅ Done when: a LiteSVM/Surfpool test shows a PDA-signed reduce-only Phoenix order CPI (or documents precisely why it is impossible) and health is readable on-chain (or documents why not). Decision recorded in `docs/DECISIONS.md`.

**Phase 1 — Core engine (≤ 4h)**
- `phoenix.ts`, `health.ts`, `liquidation.ts`, `probability.ts`, `stress.ts`, `rescue.ts`, `alerts.ts` with tests.
- ✅ Done when: `pnpm test` green; `pnpm probe` shows health %, liq price, 15-min probability, severity, and rescue options for a real account; local liq price cross-checked against Hawkeye.

**Phase 2 — Web dashboard vertical slice (≤ 5h)**
- Landing, wallet connect, Watch mode, Dashboard with HealthGauge, PositionCard, LiqLadder, StressSlider, DataStatus. Mobile-first.
- ✅ Done when: opening the deployed/preview URL on a phone, connecting Solflare/Phantom (or watching an address), shows live updating health and the stress slider recomputes instantly.
- **CHECKPOINT A (hour ~9):** if not met, cut everything except Phase 2 polish + Phase 3 rescue.

**Phase 3 — Rescue (≤ 3h)**
- RescuePlanner UI, `/rescue` flow, tx build, simulate, sign, confirm, before/after.
- ✅ Done when: a real small mainnet deposit (e.g. $2–5 USDC) is performed from the UI and the health number visibly improves; explorer link shown. Capture this on video.

**Phase 4 — Keeper + Telegram (≤ 3h)**
- Policy API, signature verification, Telegram link, watcher, state machine wiring, `keeper:simulate`.
- ✅ Done when: Telegram message arrives on a phone within ~5 s of a (simulated or real) escalation, with a working deep link into `/rescue`; no duplicate spam on restart.
- **CHECKPOINT B (hour ~17):** if not met, ship web-only alerts (browser notification + in-app banner) and keep Telegram as "coming next" only if truly unfinished.

**Phase 5 — Replay proof (≤ 3h)**
- `/replay` with auto event detection and at least ONE leverage fully working (add the rest if time).
- ✅ Done when: headline sentence renders from computed data for a real event.

**Phase 6 — Guardian program, client and activity UI (≥ 6h; start right after the spike says GO)**
- Implement §6.3–6.6 for the chosen MODE; full test suite from §6.7; `docs/SECURITY.md`; deploy; keeper crank; web GuardPanel (enable/pause/revoke, permissions panel, simulate, timeline); replay Guardian counterfactual.
- ✅ Done when: with a tiny real position on mainnet, (1) enabling Guard works in one tx, (2) the Permissions panel matches what the contract enforces, (3) a real `execute_deleverage` (triggered by lowering the policy trigger threshold or via a real move) reduces the position and writes an on-chain receipt visible in the timeline with Solscan link, (4) revoke returns authority to the owner and the owner can still trade, (5) the full test suite passes.

**Phase 7 — Hardening & submission (≥ 3h, protect this time!)**
- Fix mobile layout, empty/error states, copy, README, demo video, deploy web + keeper, submit.
- Submit by **~4 hours before the deadline** at the latest, then keep improving (edits allowed until close).

Priority tags: **P0** = Phases 0–4 + Phase 7. **P0-differentiator** = Phase 0.5 spike + Phase 6 Guardian. **P1** = Phase 5. **P2** = evidence widget (§8.6), extra leverages, share-card image.

---

## 11. TESTING REQUIREMENTS

- `packages/core`: vitest. Must cover: Φ/probability values; health clamp edge cases (zero collateral, zero position); severity thresholds (boundaries); alert hysteresis/dedupe/reminders with injected clock; rescue solver monotonicity (more collateral ⇒ safer; result meets target; minimal within tolerance); stress zero-shock equals live state; replay determinism.
- `lifeline_guardian`: tests listed in §6.7 (mainnet-fork integration tests are mandatory).
- Keeper: signature verification (valid, wrong key, expired timestamp); telegram link flow; no duplicate alerts after restart (integration test with in-memory SQLite).
- Web: smoke test (Playwright optional) for `/`, `/dashboard?demo=1`, `/replay` rendering without console errors. Manually test on a real phone.
- **Money-safety checklist before any mainnet tx:** amount shown == amount in instruction; simulate first; cap enforced; never auto-send; user signs every time.

---

## 12. ENVIRONMENT & DEPLOYMENT

`.env.example` (create all keys, no values):
```
# shared
SOLANA_RPC_URL=
PHOENIX_API_URL=https://perp-api.phoenix.trade
PHOENIX_WS_URL=wss://perp-api.phoenix.trade/v1/ws
GUARDIAN_PROGRAM_ID=
# keeper
KEEPER_SECRET_KEY=            # base58 or JSON array; low-balance, receipts only
TELEGRAM_BOT_TOKEN=
KEEPER_PUBLIC_URL=
DATABASE_PATH=./data/lifeline.db
WEB_BASE_URL=
# web
NEXT_PUBLIC_SOLANA_RPC_URL=
NEXT_PUBLIC_KEEPER_URL=
NEXT_PUBLIC_GUARDIAN_PROGRAM_ID=
```
- Web → Vercel (or similar). Keeper → Railway/Fly/Render with a persistent volume for SQLite. Add a `/healthz` check.
- Never expose the keeper secret or Telegram token to the browser.
- Root scripts: `pnpm dev`, `pnpm test`, `pnpm probe <pubkey>`, `pnpm keeper:dev`, `pnpm keeper:simulate`, `pnpm program:test`, `pnpm program:deploy`.

---

## 13. SUBMISSION PACKAGE (do not skip — it is part of "execution quality")

### 13.1 README.md structure
1. One-line promise + hero GIF/screenshot
2. **The problem** (3 sentences, written for a trader)
3. **What Lifeline does** (the 4 capabilities)
4. **Proof** (Replay headline numbers — generated, with date of event; link to `/replay`; link to on-chain receipts)
5. **Why Solana / Why Phoenix**
6. **How it works** (architecture diagram, risk model incl. the probability formula and its limits)
7. **Built during the hackathon** (explicit statement: everything in this repo was created during the hackathon; list modules)
8. **Third-party / open source** (Phoenix Rise SDK, wallet-adapter, Next.js, Recharts, etc.; RPC provider if Helius/OrbitFlare used)
9. **Run it locally** (5 commands max) · **Live demo** link · **Video** link · **Program ID + Solscan**
10. **Security & trust model** (exact permissions granted to the Guardian, what it can/cannot do, unaudited, upgrade authority; link `docs/SECURITY.md`) and **Limitations & honesty** (USDC-collateral stress test only; estimates not guarantees; simulated replay; non-custodial; not financial advice)
11. **Roadmap** (3 bullets max: more venues, optional delegated auto-protect, mobile push)

### 13.2 Demo video (2:00–2:30, screen + phone capture)
| Time | Content |
|---|---|
| 0:00–0:15 | Hook: the problem (real liquidation stat from evidence widget or a clip). "You find out after." |
| 0:15–0:40 | Open Lifeline on phone, connect wallet, live health + 15-min liquidation chance |
| 0:40–1:00 | Drag stress slider to −12% → "Liquidatable" → show liq ladder |
| 1:00–1:25 | Telegram alert arrives (simulated shock, labelled) → tap deep link |
| 1:25–1:50 | Rescue: review plan → simulate → sign → health improves → explorer link (REAL small tx) |
| 1:50–2:15 | Replay proof headline + receipts page with on-chain receipt |
| 2:15–2:30 | Why Solana, one-line vision, URL |

Rules: no unlabeled simulation; show real transaction; keep UI legible (zoom); captions on; no music louder than voice.

### 13.3 Submission form text (adapt, keep under ~200 words)
> **Lifeline** tells Phoenix perp traders — before it happens — how likely they are to be liquidated in the next 15 minutes, exactly what to do about it, and lets them fix it in one signed transaction. It combines live Phoenix margin math, a volatility-based liquidation probability, a stress-test slider, Telegram alerts with ranked rescue plans (add collateral or reduce size), and public on-chain receipts that prove alert lead time. A crash replay on real historical SOL prices shows the result. Non-custodial: Lifeline never holds funds; every rescue is signed by the trader. Built entirely during the hackathon on Phoenix's Rise SDK and Solana.

Include: GitHub link, live demo link, video link, program ID, "Built during hackathon" statement, team invite if applicable.

### 13.4 Final pre-submit checklist
- [ ] Live URL loads on mobile in < 3 s, no console errors
- [ ] Demo mode and Watch mode work with no wallet
- [ ] At least one REAL mainnet rescue tx and one on-chain receipt exist and are linked
- [ ] Telegram alert verified end-to-end on a real phone
- [ ] README complete; repo public; no secrets in history
- [ ] Video uploaded (YouTube unlisted / X) and linked
- [ ] Submission saved on hackathons.solana.com BEFORE the deadline (4:00pm ET Tue Dec 8 = 10:00pm in Lagos)

---

## 14. HUMAN-ONLY TASKS (collect in `docs/HUMAN_TODO.md`)
1. Create/fund a **demo wallet** (small USDC + ~0.1 SOL) and register it on Phoenix; open a small leveraged SOL position (keep it tiny).
2. Create a **Telegram bot** via @BotFather → token.
3. Create a **keeper keypair** (fund ~0.05 SOL) and a **program deployer** wallet (SOL for deploy rent if mainnet).
4. Get an **RPC key** (Helius/OrbitFlare free participant plans, or any provider).
5. Create **Vercel + Railway/Fly** accounts; set env vars.
6. Record the demo video; submit the form; invite teammates if any.

---

## 15. RISKS & FALLBACKS

| Risk | Fallback |
|---|---|
| Phoenix account gated/region-restricted/unregistered for the builder | Use **Watch mode** on real public addresses + recorded snapshot demo; perform rescue as **simulated + simulateTransaction output** and say so plainly; prioritise replay proof |
| Rise SDK incompatible with browser/web3.js version | Do margin/liq math in keeper/server route (Node) and expose a small API; keep adapter module isolated |
| Local liq price ≠ Hawkeye | Display Hawkeye as authoritative, show local only for stress |
| Spot (SOL) collateral accounts | Hawkeye path, stress disabled with notice (§5.4) |
| Reduce-only order semantics unclear | Ship Option A (add collateral) only; show Option B as informational |
| WS instability | REST snapshot polling fallback every 5 s with "polling" indicator |
| Program deploy cost/time | Deploy to devnet, label clearly, keep receipts page working against devnet |
| Telegram polling issues | In-app banner + browser Notification API as backup channel |
| Replay history too coarse (1m only) | State granularity limit; lead time shown as ≥ resolution; do not overstate |
| Phoenix CPI / on-chain health read impossible or too heavy | Downgrade Guardian MODE A→B→C per §6.2 and change README/UI claims to match; the rest of the product is unaffected |
| Guardian bug could hurt a real position | Mainnet demo with tiny size only; caps, cooldown, slippage band, post-condition revert; unaudited disclosure; owner pause/revoke always one tx |
| Authority cannot trade while PDA is position authority (§6.2-2) | Do NOT ship Guardian on mainnet; use MODE C and state why |
| Time overrun | Follow §0 rule 4 cut order |

---

## 16. DEFINITION OF DONE (WINNING BAR)

A judge opens the link on a phone and within 60 seconds can: (1) see a real position's live health and its chance of liquidation, (2) drag a slider and watch the outcome change, (3) see a Telegram alert and rescue plan, (4) view a real signed rescue transaction, (5) open the replay and read a computed, honest result, (6) click an on-chain receipt. Everything works, is clearly labelled where simulated, and the README explains why this belongs on Solana.

**One problem. Solved properly. Proven.**
