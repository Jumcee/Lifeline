ZERO-FUNDS MODE. I have no funded wallet and will not spend real money. Adjust the plan:

1. Make Watch mode the primary, fully real experience: discover real public Phoenix addresses with open positions (via public market fills or similar endpoints), show them as selectable examples, and run every metric on live data for them.
2. Rescue: build real Phoenix deposit/reduce instructions and verify them with simulateTransaction (sigVerify off, replaced blockhash where needed). Label results SIMULATED. Also try executing on a local mainnet fork (Surfpool/LiteSVM) with fake SOL/USDC and use it only if it works.
3. Guardian: prove with mainnet-fork tests against the real Phoenix program. Do NOT deploy to mainnet. README must say "tested on a mainnet fork, not deployed to mainnet" and the UI must not imply otherwise.
4. Remove any step in the spec that requires a funded wallet, and record every such change in docs/DECISIONS.md.
5. Everything simulated or recorded must carry a visible badge. No unlabeled mocks.
