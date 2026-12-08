# Human inputs and release gates

- **Rotate the Telegram bot token.** A token was committed in an earlier `.env.example` revision and remains in git history. It has been removed from the working tree and moved to the ignored `.env`, but only @BotFather can revoke it.
- **Vercel deploy:** authenticate the Vercel CLI or provide `VERCEL_TOKEN` (and team/org). No deployment has been made yet.
- **Phone test:** open the deployed URL at 390px with Solflare/Phantom, or use Watch mode. Record the screen for the demo.
- **Telegram chat:** the keeper and labelled `keeper:simulate` flow are implemented and tested, but no chat is linked. From a phone, send `/start <token>` to the bot after `POST /link/telegram {authority}` (the token expires after 10 minutes). Until then the keeper returns the rendered message with `sent:false` and a clear reason. The bot token itself is valid; the missing piece is the human `/start` message that supplies a `chat_id`.
- **Guardian fork spike:** Cargo, Rust, Anchor 0.30.1 and Solana CLI 1.18.17 are now installed, but Surfpool, LiteSVM and cloned Phoenix accounts are missing. The seven Phase 0.5 CPI questions therefore remain unresolved and Guardian ships as MODE C (receipts-only). A mainnet-fork spike is still required before claiming MODE A/B. The MODE C program is not deployed; its Anchor placeholder ID must not be presented as a live program.
- **Real rescue transaction:** only needed for the “real mainnet tx” checklist item. It is intentionally skipped in zero-funds mode; the UI builds and simulates instead.
- **Submission:** upload the video, set the GitHub/live-demo links, and save the hackathon form before the deadline.
