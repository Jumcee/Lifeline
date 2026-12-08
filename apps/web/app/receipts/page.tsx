export default function Receipts() {
  return (
    <main>
      <nav>
        <a href="/">← Lifeline</a>
        <b>PUBLIC RECEIPTS</b>
      </nav>
      <section className="panel centered">
        <h1>No receipts loaded</h1>
        <p>
          Connect a deployed <code>lifeline_guardian</code> program ID to read
          public alert and rescue receipts.
        </p>
      </section>
    </main>
  );
}
