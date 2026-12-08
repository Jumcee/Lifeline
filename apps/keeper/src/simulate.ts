const base = process.env.KEEPER_PUBLIC_URL ?? "http://localhost:3001";
const authority = process.argv[2];
const shock =
  process.argv[3] === undefined ? undefined : Number(process.argv[3]);
const walletUsdc =
  process.argv[4] === undefined ? undefined : Number(process.argv[4]);

if (!authority) {
  console.error(
    "Usage: pnpm keeper:simulate <authority> [shockPct] [walletUsdc]",
  );
  process.exit(1);
}
if (shock !== undefined && !Number.isFinite(shock)) {
  console.error("shockPct must be a number, for example -15 or 15");
  process.exit(1);
}
if (walletUsdc !== undefined && !Number.isFinite(walletUsdc)) {
  console.error("walletUsdc must be a number");
  process.exit(1);
}

const response = await fetch(`${base}/simulate`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ authority, shockPct: shock, walletUsdc }),
});

const text = await response.text();
if (!response.ok) {
  console.error(`Simulation failed (HTTP ${response.status}): ${text}`);
  process.exit(1);
}
const result = JSON.parse(text) as {
  sent?: boolean;
  reason?: string;
  message?: string;
  tag?: string;
};
console.log(`${result.tag ?? "[SIMULATED PRICE]"} delivery result`);
console.log(result.message ?? text);
if (!result.sent) {
  console.log(`\nNot delivered: ${result.reason ?? "unknown reason"}`);
  process.exitCode = 2;
}

export {};
