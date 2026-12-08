export default function Receipts(): JSX.Element {
  const programId =
    process.env.NEXT_PUBLIC_LIFELINE_GUARDIAN_PROGRAM_ID?.trim() || "";
  return (
    <main>
      <nav>
        <a href="/">← Lifeline</a>
        <div className="nav-links">
          <a href="/guardian">Guardian</a>
          <a href="/dashboard?demo=1">Dashboard</a>
        </div>
      </nav>
      <section className="panel centered">
        <div className="panel-head">
          <p>PUBLIC RECEIPTS</p>
          <span className="tag simulation">MODE C · NO DEPLOYMENT</span>
        </div>
        <h1>No receipts loaded</h1>
        <p className="note">
          Receipts appear only after the <code>lifeline_guardian</code> program
          is deployed and the feed reads its accounts. This build does not
          invent or seed receipt data.
        </p>
        {programId ? (
          <p className="note">
            Configured program ID: <code className="break">{programId}</code>
          </p>
        ) : (
          <p className="note">
            No <code>NEXT_PUBLIC_LIFELINE_GUARDIAN_PROGRAM_ID</code> is set. The
            repository uses only the Anchor placeholder; it is not a live
            program.
          </p>
        )}
        <div className="actions">
          <a className="button secondary" href="/guardian">
            Guardian scope and evidence
          </a>
          <a className="button secondary" href="/dashboard?demo=1">
            Open dashboard
          </a>
        </div>
      </section>
    </main>
  );
}
