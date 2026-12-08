export default function Rescue() {
  return (
    <main>
      <nav>
        <a href="/dashboard?demo=1">← Dashboard</a>
        <b>RESCUE</b>
      </nav>
      <section className="panel centered">
        <p className="simulation">RECOMPUTE FROM LIVE STATE BEFORE SIGNING</p>
        <h1>Restore your safety buffer</h1>
        <p>
          You will review a Phoenix USDC deposit. Lifeline never sends a
          transaction automatically.
        </p>
        <div className="rescue">
          <div>
            <b>Recommended</b>
            <strong>Add $64.00 USDC</strong>
            <span>Amount is capped by available wallet balance.</span>
          </div>
        </div>
        <label className="check">
          <input type="checkbox" disabled /> I understand the final amount is
          calculated from live Phoenix state.
        </label>
        <button disabled>Connect wallet to simulate</button>
        <p className="note">
          Simulation, amount-cap, maintenance, and wallet-rejection states are
          enforced after wallet connection.
        </p>
      </section>
    </main>
  );
}
