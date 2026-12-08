# Lifeline security model

| Threat                              | Current mitigation / status                                                              |
| ----------------------------------- | ---------------------------------------------------------------------------------------- |
| Malicious keeper                    | Keeper has no custody. It can only emit receipts in the current scaffold.                |
| Compromised owner key               | An owner can revoke a policy, but a compromised signing key remains a wallet-level risk. |
| Phoenix parameter or oracle changes | Recompute against current Phoenix data; do not trust URL-provided rescue amounts.        |
| Slippage / sandwich                 | MODE A is disabled until reduce-only price-band CPI and post-condition fork tests pass.  |
| Stale data                          | Risk state is stale after 15 seconds; alerts must not recover from stale state.          |
| Repeated deleverages                | MODE A design specifies per-call/window caps and cooldown; not activated yet.            |

The code is unaudited. No mainnet Guardian deployment has been made. Never treat a simulated result as a guarantee.
