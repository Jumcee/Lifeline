# Human inputs and release gates

- **Rotate the Telegram bot token.** A token was committed in an earlier `.env.example` revision and remains in git history. It has been removed from the working tree and moved to the ignored `.env`, but only @BotFather can revoke it.
- **Vercel deploy:** authenticate the Vercel CLI or provide `VERCEL_TOKEN` (and team/org). No deployment has been made yet.
- **Phone test:** open the deployed URL at 390px with Solflare/Phantom, or use Watch mode. Record the screen for the demo.
- **Telegram chat:** the keeper and labelled `keeper:simulate` flow are implemented and tested, but no chat is linked. From a phone, send `/start <token>` to the bot after `POST /link/telegram {authority}` (the token expires after 10 minutes). Until then the keeper returns the rendered message with `sent:false` and a clear reason. The bot token itself is valid; the missing piece is the human `/start` message that supplies a `chat_id`.
- **Mainnet fork toolchain:** install Cargo, Solana CLI, Anchor and Surfpool (or LiteSVM fixtures) to run the Phase 0.5 delegated-order/CPI spike. No Solana/Anchor binaries exist in this environment, which is why Guardian ships as MODE C.
- **Real rescue transaction:** only needed for the “real mainnet tx” checklist item. It is intentionally skipped in zero-funds mode; the UI builds and simulates instead.
- **Submission:** upload the video, set the GitHub/live-demo links, and save the hackathon form before the deadline.
