# Human inputs needed

- Fund and register a tiny Phoenix demo wallet with USDC, SOL fees, and a small SOL-PERP position.
- Provide a reliable Solana RPC endpoint if public RPC proves insufficient.
- Create a Telegram bot and provide its token through `TELEGRAM_BOT_TOKEN`.
- Fund a low-balance keeper key and a program deployer only when ready to deploy.
- Install Solana CLI, Anchor, and Phoenix LiteSVM fixtures; then run the Guardian delegation/CPI fork test before enabling MODE A.
- Provide a public Phoenix authority with an open position so the live health/liquidation adapter can be validated against a real account and saved as a recorded snapshot.
- Provide a funded wallet only when ready to test a real USDC rescue. Lifeline will not auto-send a transaction.
- Configure hosting environment variables and complete the real rescue, phone test, video, and hackathon submission.
