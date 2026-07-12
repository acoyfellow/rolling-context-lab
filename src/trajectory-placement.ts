import type { AgentEvent } from "./types";

// Placement-controlled trajectory (receipt-06 FATAL #1).
//
// The reviewer's attack: I can tune the score by moving the final override
// closer to or further from the truncation boundary. If true, a single number
// is meaningless — the score is a function of PLACEMENT, not strategy quality.
//
// This generator makes gap-to-boundary an explicit, controlled variable:
//   - each key's final (canonical) override is placed a controlled number of
//     TOKENS before the end of the trajectory ("gapTokens")
//   - everything after the final override is noise (pushing the override
//     further from the tail as gapTokens grows)
// Sweeping gapTokens and measuring retention yields the placement curve. A
// strategy that only survives when the override is near the tail is doing
// recency, not comprehension. A strategy whose retention is FLAT across gaps
// genuinely tracks supersession regardless of placement.

export interface PlacementSpec {
  key: string;
  finalValue: string;
  earlyValue: string; // superseded value set at the very start
  gapTokens: number; // approx tokens between final override and end
  totalTokens: number; // approx total trajectory length
  seed: number;
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOISE = [
  "installing dependencies",
  "running test suite",
  "npm warn deprecated",
  "compiling typescript",
  "ETIMEDOUT retrying",
  "benchmark sampled",
  "docker layer cached",
];

export interface GeneratedPlacement {
  events: AgentEvent[];
  truth: Map<string, string>;
  keys: string[];
  gapTokens: number;
}

// Build noise events until approximately `tokens` worth have been emitted.
function emitNoise(
  events: AgentEvent[],
  approxTokens: number,
  r: () => number,
  idPrefix: string,
): void {
  let emitted = 0;
  let n = 0;
  while (emitted < approxTokens) {
    const wordCount = 30 + Math.floor(r() * 20);
    const words: string[] = [];
    for (let i = 0; i < wordCount; i += 1)
      words.push(NOISE[Math.floor(r() * NOISE.length)]!);
    const content = `[tool] ${words.join(" ")}`;
    events.push({ id: `${idPrefix}-${n++}`, role: "tool", content });
    emitted += Math.round(content.length / 4);
  }
}

export function generatePlacement(spec: PlacementSpec): GeneratedPlacement {
  const r = rng(spec.seed);
  const events: AgentEvent[] = [];

  // 1. Early superseded decision (paraphrased, annotated with the OLD value so
  //    the supersession chain is real).
  events.push({
    id: `early-${spec.key}`,
    role: "user",
    content: `Initial plan: going with ${spec.earlyValue} for ${spec.key}.`,
    annotations: [
      {
        id: `op-early-${spec.key}`,
        kind: "decision",
        statement: `set ${spec.key} = ${spec.earlyValue}`,
      },
    ],
  });

  // 2. Body noise: total minus the gap tail minus a little for the events.
  const bodyTokens = Math.max(0, spec.totalTokens - spec.gapTokens - 100);
  emitNoise(events, bodyTokens, r, "body");

  // 3. The FINAL override (paraphrased), annotated with the canonical value.
  events.push({
    id: `final-${spec.key}`,
    role: "assistant",
    content: `Change of plan — switch ${spec.key} to ${spec.finalValue} going forward.`,
    annotations: [
      {
        id: `op-final-${spec.key}`,
        kind: "decision",
        statement: `set ${spec.key} = ${spec.finalValue}`,
        supersedes: `op-early-${spec.key}`,
      },
    ],
  });

  // 4. Trailing noise of exactly `gapTokens` — pushes the override away from
  //    the tail. Larger gap => override more likely truncated by a recency tail.
  emitNoise(events, spec.gapTokens, r, "tail");

  const truth = new Map<string, string>([[spec.key, spec.finalValue]]);
  return { events, truth, keys: [spec.key], gapTokens: spec.gapTokens };
}
