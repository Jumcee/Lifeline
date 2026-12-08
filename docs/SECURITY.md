# Lifeline security model

This is unaudited hackathon code. Lifeline never takes custody of user funds. The shipped Guardian is **MODE C (receipts-only)** and is **not deployed**. The web, keeper and rescue builder are separate Trust boundaries.

## Current permissions

| Component                  | Can                                                                                             | Cannot                                                                     |
| -------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Web dashboard              | Read public Phoenix data, recompute risk, build and simulate an unsigned rescue                 | Sign, send, withdraw or trade for the user                                 |
| Keeper                     | Register signed policies, evaluate public accounts, send Telegram messages, persist alert state | Move funds, sign for the user, place orders, read private keys             |
| `lifeline_guardian` MODE C | Create/update/pause/revoke policies; record alert and rescue receipts                           | Trade, open/increase/reduce positions, withdraw collateral, invoke Phoenix |
| Trader wallet              | Sign rescue and policy messages                                                                 | Delegate custody of funds to Lifeline                                      |

There is no `execute_deleverage` instruction and no Phoenix CPI in the shipped program. A future MODE A/B would require a separate, tested implementation and an explicit disclosure.

## Threat model

| Threat                                   | Current mitigation                                                                                                                                                               | Residual risk                                                                                                                                                                                                  |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Malicious keeper                         | The keeper has no custody and can only produce alert/rescue receipts in MODE C. Policy registration and deletion require a wallet signature over the authority plus a timestamp. | A malicious keeper can withhold alerts or send misleading messages. Users should treat the public dashboard as the source of truth.                                                                            |
| Malicious cranker                        | There is no on-chain deleverage path to crank. Receipts can only be written by the stored keeper (`record_alert`) or the owner (`record_rescue`).                                | None for funds in MODE C.                                                                                                                                                                                      |
| Compromised owner key                    | Policy pause/revoke/close are owner-signed; program PDAs cannot withdraw collateral.                                                                                             | A compromised wallet can change or revoke its own policy and sign rescues. This is a wallet-level risk outside Lifeline.                                                                                       |
| Compromised keeper key                   | The key can write alert receipts and, in a future mode, could be allowlisted. It cannot move user funds. Rotation is a deploy-time operation.                                    | Receipt spam or misleading attestations; rate-limited by cooldown and payer rent.                                                                                                                              |
| Phoenix parameter / oracle change        | Live display uses Phoenix’s authoritative margin and liquidation values. Stress/rescue preserve live margin ratios and Phoenix risk factors.                                     | A first-order model can diverge from Phoenix after large moves, funding, fees or parameter changes.                                                                                                            |
| Oracle lag or stale data                 | The UI exposes LIVE/STALE/RECORDED. Keeper evaluations skip transitions when the snapshot is stale, and never send RECOVERED from stale data.                                    | REST polling every 5 seconds is not a real-time WS feed; a fast move can land between polls.                                                                                                                   |
| Slippage / sandwich                      | Rescue is simulated before the wallet is allowed to sign. The reduce packet is reduce-only IOC with a price band built from live Phoenix data.                                   | Zero-funds mode does not send a transaction. A future live send still depends on wallet review and market conditions.                                                                                          |
| Repeated tiny deleverages / griefing     | MODE C has no deleverage. Receipt writes use a slot cooldown and keeper-only authority. The future policy schema has per-call/window caps.                                       | Receipt rent griefing is bounded by the keeper paying rent; unused design fields are not active controls.                                                                                                      |
| Stale or replayed signature              | Policy requests reject timestamps older than 5 minutes or more than 60 seconds in the future; the signed text must include the authority and timestamp.                          | Clock skew at the client can cause a valid request to be rejected.                                                                                                                                             |
| Telegram link-token replay / chat hijack | Link tokens are one-time, expire after 10 minutes, and are consumed by `/start`. Issuing a new token invalidates older tokens for the same authority. Chat IDs stay server-side. | Anyone who obtains a token before it expires can bind a chat to that public authority. Delivery is not custody, but it is a privacy consideration.                                                             |
| Secret leakage                           | `.env` is ignored; no secret is printed by the app.                                                                                                                              | A Telegram bot token and Helius key were committed in an earlier `.env.example` revision. They must be rotated and purged from history before submission; see `docs/HUMAN_TODO.md`. Treat them as compromised. |
| Local state tampering                    | Keeper state is written atomically to `${DATABASE_PATH}.json`. The keeper is server-side, not exposed to the browser.                                                            | Anyone with filesystem access can edit policies or link a chat. Protect the host and the file.                                                                                                                 |
| RPC / Phoenix outage                     | Requests use timeouts; failed keeper loads retry and do not fire alerts. The UI keeps recorded/watch fallbacks.                                                                  | No data means no protection. The dashboard clearly shows stale or recorded state.                                                                                                                              |
| Upgrade authority / deployment           | No program is deployed. A future deployment must disclose the upgrade authority and preferably move it to a multisig or make it immutable.                                       | The repository uses the Anchor placeholder program ID; it must not be presented as live.                                                                                                                       |

## Program invariants (MODE C)

- Policy PDA: `["policy", owner]` with the stored bump.
- Receipt PDA: `["receipt", policy, next_seq.to_le_bytes()]`; sequence numbers are monotonic and checked for overflow.
- Bounds: trigger 500–4,000 bps, target above trigger and at most 8,000 bps, per-call reduction 100–5,000 bps, window budget at least the per-call cap and at most 10,000 bps, cooldown at least 10 slots, slippage 10–500 bps, expiry within 90 days, 1–8 unique assets.
- Allowlisted mode requires a non-default keeper.
- `record_alert` requires the stored keeper, Active status, receipt kind 0–1, health values at most 10,000, and the cooldown.
- `record_rescue` requires the owner, kind 2–3, a non-revoked policy, and a post-health value at most 10,000.
- `close_policy` requires Paused or Revoked; receipts remain as history.
- The program transfers lamports only for rent and closing a policy.

## Known limitations and release gates

- No mainnet-fork or LiteSVM test of Phoenix delegated authority, health reads, reduce-only CPI, account metas or post-conditions exists. MODE A/B are not claimed.
- No Guardian deployment and no on-chain receipt exists.
- No real signed rescue transaction was sent in zero-funds mode; only `simulateTransaction` was run.
- Telegram delivery has not been verified on a phone because no chat has completed `/start`.
- The web deployment is not live; Vercel authentication is a human gate.
- Stress is USDC-collateral only; spot-collateral accounts show Phoenix’s liquidation price without a local stress number.
- The probability model is an estimate with no jumps, drift, funding or execution modelling.

If any of these gates are later completed, update this file and the UI labels before making a stronger claim.

## Reporting

Do not use real funds with this build. If you find a vulnerability, open a private report to the repository owner; do not test against other users’ accounts or wallets.
