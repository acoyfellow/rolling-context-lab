import type { AgentEvent } from "./types";

// Derived ground truth (attack B1/B2, gate 2/6).
//
// The answer key is COMPUTED from event structure, not authored by hand. A
// "decision" trajectory is a stream of `set key = value` operations interleaved
// with noise. The current, correct value of any key is the LAST event that set
// it — decided by event order, not by a label anyone typed. A compactor that
// drops or garbles the latest override will cause a judge to report a stale
// value, and the deterministic checker (which reads the full raw trajectory)
// catches it.
//
// This does not eliminate fixture authorship (I still write the events), which
// is why gate 2 also requires real harvested trajectories. What it removes is
// SELF-AUTHORED ANSWERS: the correct answer is a function of the trajectory.

export interface DecisionOp {
  key: string;
  value: string;
}

// Matches `set key = value` anywhere in a line (case-insensitive on `set`),
// capturing the value to end-of-line. One set-op per line is assumed.
const SET_RE = /\bset\s+([a-zA-Z0-9_.-]+)\s*=\s*(.+?)\s*$/i;

export function parseDecisionOps(event: AgentEvent): DecisionOp[] {
  const ops: DecisionOp[] = [];
  for (const line of event.content.split("\n")) {
    const match = SET_RE.exec(line.trim());
    if (match && match[1] && match[2])
      ops.push({ key: match[1], value: match[2] });
  }
  return ops;
}

// Compute the correct final value of every key from raw event order.
export function deriveFinalDecisions(
  events: AgentEvent[],
): Map<string, string> {
  const state = new Map<string, string>();
  for (const event of events) {
    for (const op of parseDecisionOps(event)) {
      state.set(op.key, op.value);
    }
  }
  return state;
}

// Full supersession history for a key: every value it ever held, in order.
export function deriveHistory(events: AgentEvent[], key: string): string[] {
  const history: string[] = [];
  for (const event of events) {
    for (const op of parseDecisionOps(event)) {
      if (op.key === key) history.push(op.value);
    }
  }
  return history;
}

// Keys that were actually overridden at least once (the discriminating ones:
// a strategy is only tested on retention where a stale answer is possible).
export function supersededKeys(events: AgentEvent[]): string[] {
  const counts = new Map<string, number>();
  for (const event of events) {
    for (const op of parseDecisionOps(event)) {
      counts.set(op.key, (counts.get(op.key) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .filter(([, n]) => n > 1)
    .map(([k]) => k)
    .sort();
}
