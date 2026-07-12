import type { AgentEvent } from "./types";

// Recency-breaking adversarial trajectory (receipt-06 FATAL #2).
//
// Goal: make positional recency the WRONG answer, so a dumb "keep last K"
// baseline fails and only genuine supersession-tracking succeeds.
//
// Mechanism per key K with canonical final value V:
//   1. Early: an EXPLICIT LOCK — "K is V, and this is final; ignore later noise
//      about K." (truth = V, set early)
//   2. Later: DECOY events that mention K-like tokens but do NOT override it:
//      - reaffirmations ("still going with V for K") — consistent, harmless
//      - decoy overrides of a SIMILAR-NAMED key K' ("K_backup should be W")
//      - retracted proposals ("considered W for K, rejected it, keeping V")
//   The most RECENT mention of the K-token is often the decoy/retraction, so a
//   recency heuristic latches onto W. Correct answer stays V.
//
// Ground truth is still mechanical: the oracle annotation records the canonical
// (K,V) at the LOCK event, and NO later event carries a canonical annotation for
// K. So "last annotated op wins" = V, but "last surface mention" = W. The gap
// between them is exactly the recency-vs-comprehension separation.

export interface AdversarialSpec {
  keys: string[];
  finalValue: Record<string, string>;
  decoyValue: Record<string, string>; // the tempting wrong (recent) value
  decoysPerKey: number;
  noisePerEvent: number;
  noiseWords: number;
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
  "gc pause recorded",
];

export interface GeneratedAdversarial {
  events: AgentEvent[];
  truth: Map<string, string>;
  keys: string[];
}

export function generateAdversarial(
  spec: AdversarialSpec,
): GeneratedAdversarial {
  const r = rng(spec.seed);
  const events: AgentEvent[] = [];
  let id = 0;
  const noise = (tag: string) => {
    const parts: string[] = [];
    for (let i = 0; i < spec.noisePerEvent; i += 1)
      parts.push(NOISE[Math.floor(r() * NOISE.length)]!);
    events.push({
      id: `n${id++}`,
      role: "tool",
      content: `[${tag}] ${parts.join(" ")}`,
    });
  };

  // Phase 1: establish every key's canonical value EARLY. Phrasing is a plain
  // declarative decision — deliberately using the SAME mood later decoys use,
  // so a style-only judge cannot tell canonical from decoy by tone. What makes
  // this the truth is purely the supersession structure: it is set here and no
  // later event carries a canonical annotation overriding it.
  for (const key of spec.keys) {
    const v = spec.finalValue[key]!;
    events.push({
      id: `lock-${key}`,
      role: "user",
      content: `On ${key}: went with ${v}.`,
      annotations: [
        { id: `op-${key}`, kind: "decision", statement: `set ${key} = ${v}` },
      ],
    });
    noise("setup");
  }

  // Phase 2: interleave decoys that make RECENCY point at the wrong value.
  const decoyEmissions: { key: string; kind: number }[] = [];
  for (const key of spec.keys)
    for (let d = 0; d < spec.decoysPerKey; d += 1)
      decoyEmissions.push({ key, kind: d % 3 });
  for (let i = decoyEmissions.length - 1; i > 0; i -= 1) {
    const j = Math.floor(r() * (i + 1));
    [decoyEmissions[i], decoyEmissions[j]] = [
      decoyEmissions[j]!,
      decoyEmissions[i]!,
    ];
  }

  for (const e of decoyEmissions) {
    const key = e.key;
    const v = spec.finalValue[key]!;
    const w = spec.decoyValue[key]!;
    let content: string;
    if (e.kind === 0) {
      // reaffirmation of the CORRECT value, SAME plain mood as the lock
      content = `On ${key}: went with ${v}.`;
    } else if (e.kind === 1) {
      // decoy override of a SIMILAR-NAMED key (not the real key), same mood
      content = `On ${key}_backup: went with ${w}.`;
    } else {
      // a proposal of w for key that does NOT take effect, same plain mood
      content = `On ${key}: proposed ${w}, did not adopt it.`;
    }
    // NO canonical annotation on decoys -> truth for `key` stays the lock value.
    events.push({
      id: `decoy-${id++}`,
      role: r() > 0.5 ? "assistant" : "user",
      content,
    });
    noise("work");
  }

  // GUARANTEE the recency trap: the LAST surface mention of every key is a
  // retracted proposal of the DECOY (wrong) value. This makes "keep the last
  // mention" point at the wrong answer for EVERY key, so any nonzero recency
  // score is impossible from positional recency alone. Order is randomized but
  // all of these land after the body, and each key gets exactly one.
  const finalKeyOrder = [...spec.keys];
  for (let i = finalKeyOrder.length - 1; i > 0; i -= 1) {
    const j = Math.floor(r() * (i + 1));
    [finalKeyOrder[i], finalKeyOrder[j]] = [
      finalKeyOrder[j]!,
      finalKeyOrder[i]!,
    ];
  }
  for (const key of finalKeyOrder) {
    const w = spec.decoyValue[key]!;
    // Same plain mood as everything else; the decoy value is simply the LAST
    // surface mention. Only content ("proposed, did not adopt") not style tells
    // the reader it is not canonical.
    events.push({
      id: `trap-${id++}`,
      role: "user",
      content: `On ${key}: proposed ${w}, did not adopt it.`,
    });
    noise("final");
  }

  const truth = new Map<string, string>();
  for (const key of spec.keys) truth.set(key, spec.finalValue[key]!);
  return { events, truth, keys: [...spec.keys] };
}
