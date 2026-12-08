const base = process.env.KEEPER_PUBLIC_URL ?? "http://localhost:3001";
const authority = process.argv[2];
if (!authority) throw new Error("Usage: pnpm keeper:simulate <authority>");
fetch(`${base}/simulate`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ authority }),
}).then(async (r) => console.log(await r.text()));
