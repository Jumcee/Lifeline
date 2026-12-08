import Fastify from "fastify";
import { transition, type AlertState } from "@lifeline/core/alerts";
const app = Fastify({ logger: true });
const policies = new Map<string, { telegram?: string; state: AlertState }>();
app.get("/healthz", async () => ({ ok: true, service: "lifeline-keeper" }));
app.get(
  "/policies/:authority",
  async (r) =>
    policies.get((r.params as { authority: string }).authority) ?? null,
);
app.post("/policies", async (r) => {
  const b = r.body as { authority?: string };
  if (!b.authority) return app.httpErrors.badRequest("authority required");
  policies.set(b.authority, { state: { severity: "OK", reminders: 0 } });
  return { ok: true };
});
app.post("/link/telegram", async () => ({
  token: crypto.randomUUID(),
  expiresInSeconds: 600,
}));
app.post("/simulate", async (r) => {
  const b = r.body as { authority?: string };
  const p = b.authority ? policies.get(b.authority) : undefined;
  if (!p) return { sent: false, reason: "policy not found" };
  const result = transition(p.state, "CRITICAL", Date.now());
  p.state = result.state;
  return {
    sent: result.event !== undefined,
    tag: "[SIMULATED PRICE]",
    event: result.event,
    deepLink: `${process.env.WEB_BASE_URL ?? "http://localhost:3000"}/rescue?wallet=${b.authority}`,
  };
});
app.listen({ port: Number(process.env.PORT ?? 3001), host: "0.0.0.0" });
