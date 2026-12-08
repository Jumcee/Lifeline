export default function Guardian(): JSX.Element {
  const programId =
    process.env.NEXT_PUBLIC_LIFELINE_GUARDIAN_PROGRAM_ID?.trim() || "";
  return (
    <main>
      <nav>
        <a href="/">← Lifeline</a>
        <div className="nav-links">
          <a href="/receipts">Receipts</a>
          <a href="/dashboard?demo=1">Dashboard</a>
        </div>
      </nav>

      <section className="panel">
        <div className="panel-head">
          <p>GUARDIAN</p>
          <span className="tag simulation">MODE C · RECEIPTS ONLY</span>
        </div>
        <h1>Honest scope: no automatic deleveraging.</h1>
        <p className="lede">
          Lifeline ships a receipts-only Guardian. It can register a policy and
          record alert and rescue receipts on-chain, but it cannot trade, open
          positions, increase exposure or withdraw collateral. The one-tap
          rescue stays in the trader&apos;s wallet.
        </p>
        <p className="note">
          MODE C was chosen because the delegated-order CPI spike could not be
          executed here: Surfpool, LiteSVM and cloned Phoenix accounts are not
          available. The seven Phase 0.5 questions remain open, so MODE A/B are
          not claimed.
        </p>
      </section>

      <section className="panel">
        <div className="panel-head">
          <p>WHAT THE PROGRAM CONTAINS</p>
          <span className="data-status recorded">UNAUDITED HACKATHON CODE</span>
        </div>
        <div className="positions">
          <article className="position-card">
            <div className="position-head">
              <b>Policy lifecycle</b>
              <span className="tag ok">Implemented</span>
            </div>
            <p className="note">
              <code>init_policy</code>, <code>update_policy</code>,{" "}
              <code>pause</code>, <code>resume</code>, <code>revoke</code> and{" "}
              <code>close_policy</code>, with bounds, expiry, PDA derivation and
              owner/keeper checks.
            </p>
          </article>
          <article className="position-card">
            <div className="position-head">
              <b>Receipts</b>
              <span className="tag ok">Implemented</span>
            </div>
            <p className="note">
              <code>record_alert</code> and <code>record_rescue</code> create
              monotonic receipt accounts for alert lead time and user-signed
              rescues.
            </p>
          </article>
          <article className="position-card">
            <div className="position-head">
              <b>Deleveraging CPI</b>
              <span className="tag critical">Not implemented</span>
            </div>
            <p className="note">
              There is no <code>execute_deleverage</code> instruction and no
              Phoenix CPI. No program path can move funds or place an order.
            </p>
          </article>
        </div>
        <p className="note">
          Host tests: <code>cargo test</code> runs 7 unit tests for bounds,
          duplicate assets, keeper requirements, expiry and receipt kinds.{" "}
          <code>cargo fmt --check</code> is clean. These are not mainnet-fork
          tests.
        </p>
      </section>

      <section className="panel">
        <div className="panel-head">
          <p>PROGRAM ID</p>
          <span className="tag simulation">NOT DEPLOYED</span>
        </div>
        {programId ? (
          <code className="break">{programId}</code>
        ) : (
          <p className="note">
            No deployed program ID is configured. The repository contains the
            Anchor placeholder only; it must not be presented as live.
          </p>
        )}
        <p className="note">
          Receipts remain empty until a program is deployed and the feed is
          wired. The web dashboard, stress test, replay, alerts and user-signed
          rescue all work without the program.
        </p>
        <div className="actions">
          <a className="button secondary" href="/receipts">
            Open receipts
          </a>
          <a className="button secondary" href="/dashboard?demo=1">
            Open dashboard
          </a>
        </div>
      </section>

      <footer>
        Unaudited hackathon code. Not audited. No automatic trading. Use small
        amounts if you deploy a future mode.
      </footer>
    </main>
  );
}
