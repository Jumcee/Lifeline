# Human inputs and release gates

- **Rotate the Telegram bot token.** A token was committed in an earlier `.env.example` revision and remains in git history. It has been removed from the working tree and moved to the ignored `.env`, but only @BotFather can revoke it.
- **Vercel deploy:** authenticate the Vercel CLI or provide `VERCEL_TOKEN` (and team/org). No deployment has been made yet.
- **Phone test:** open the deployed URL at 390px with Solflare/Phantom, or use Watch mode. Record the screen for the demo.
- **Telegram chat:** link a real chat with `/start <token>` from the keeper. Without a `chat_id`, the bot can build messages but cannot deliver them.
- **Mainnet fork toolchain:** install Cargo, Solana CLI, Anchor and Surfpool (or LiteSVM fixtures) to run the Phase 0.5 delegated-order/CPI spike. No Solana/Anchor binaries exist in this environment, which is why Guardian ships as MODE C.
- **Real rescue transaction:** only needed for the “real mainnet tx” checklist item. It is intentionally skipped in zero-funds mode; the UI builds and simulates instead.
- **Submission:** upload the video, set the GitHub/live-demo links, and save the hackathon form before the deadline.
