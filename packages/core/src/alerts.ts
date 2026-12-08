import type { Severity } from "./types";
export type AlertEvent = "ESCALATED" | "RECOVERED" | "REMINDER";
export interface AlertState {
  severity: Severity;
  candidate?: Severity;
  candidateSince?: number;
  lastSent?: number;
  reminders: number;
}
const rank: Record<Severity, number> = {
  OK: 0,
  WATCH: 1,
  WARNING: 2,
  CRITICAL: 3,
};
export function transition(
  current: AlertState,
  next: Severity,
  now: number,
): { state: AlertState; event?: AlertEvent } {
  if (rank[next] > rank[current.severity])
    return {
      state: { severity: next, lastSent: now, reminders: 0 },
      event: "ESCALATED",
    };
  if (rank[next] < rank[current.severity]) {
    if (current.candidate !== next)
      return { state: { ...current, candidate: next, candidateSince: now } };
    if (now - (current.candidateSince ?? now) >= 60000)
      return {
        state: { severity: next, lastSent: now, reminders: 0 },
        event: "RECOVERED",
      };
    return { state: current };
  }
  const gap = current.severity === "CRITICAL" ? 180000 : 600000;
  if (
    next !== "OK" &&
    now - (current.lastSent ?? 0) >= gap &&
    current.reminders < (next === "CRITICAL" ? 5 : Infinity)
  )
    return {
      state: { ...current, lastSent: now, reminders: current.reminders + 1 },
      event: "REMINDER",
    };
  return {
    state: { ...current, candidate: undefined, candidateSince: undefined },
  };
}
