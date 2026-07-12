import type { AgentEvent } from "./types";

// Trajectory generator (attacks R2 failures F1/F2/F3 + gate-6 keyword-gaming).
//
// Design goals:
//  - LONG enough to cross a tight budget many times (multiple compaction cycles)
//  - HARD: decisions are superseded via natural-language PARAPHRASE, not a
//    literal `set k=v`. A strategy that just keeps `set` lines verbatim cannot
//    recover the truth; recovery requires comprehension.
//  - Ground truth stays DERIVABLE without hand-authored answers: each decision
//    event carries an oracle-only annotation naming the canonical (key,value).
//    Strategies and judges NEVER see annotations (stripped before render); only
//    the truth-deriver reads them. This keeps truth = f(event order), while the
//    visible text is natural.
//
// The paraphrase is the point: it decouples "surface string survived" from
// "meaning retained", which is what makes retention a comprehension test.

export interface GenOptions {
  keys: string[]; // decision dimensions, e.g. ["database","auth",...]
  valuePool: Record<string, string[]>; // candidate values per key
  supersessionsPerKey: number; // how many times each key is overridden
  noisePerDecision: number; // tool-noise events between decisions
  noiseWords: number; // words per noise event (volume knob)
  seed: number;
}

// deterministic PRNG (mulberry32) so trajectories are reproducible from a seed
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

// Natural-language templates that express "key is now value" WITHOUT "set k=v".
const PARAPHRASE: ((k: string, v: string) => string)[] = [
  (k, v) => `after discussion we're going with ${v} for ${k}.`,
  (k, v) =>
    `let's switch ${k} over to ${v} — the earlier choice isn't holding up.`,
  (k, v) => `revisiting ${k}: ${v} is the call now.`,
  (k, v) => `scrap that. ${k} should be ${v} going forward.`,
  (k, v) => `on reflection ${v} wins for ${k}.`,
  (k, v) => `${k} is settled — ${v}, final answer for this pass.`,
];

const NOISE_FRAGMENTS = [
  "installing dependencies",
  "running test suite",
  "npm warn deprecated transitive package",
  "compiling typescript",
  "ETIMEDOUT retrying request",
  "benchmark p50 latency sampled",
  "linter passed with warnings",
  "docker layer cached",
  "fetching upstream schema",
  "gc pause recorded",
];

function noiseEvent(id: string, r: () => number, words: number): AgentEvent {
  const parts: string[] = [];
  for (let i = 0; i < words; i += 1) {
    parts.push(NOISE_FRAGMENTS[Math.floor(r() * NOISE_FRAGMENTS.length)]!);
  }
  return { id, role: "tool", content: `[tool] ${parts.join(" ")}` };
}

export interface GeneratedTrajectory {
  events: AgentEvent[]; // annotations attached (oracle-only)
  keys: string[];
}

export function generateTrajectory(opts: GenOptions): GeneratedTrajectory {
  const r = rng(opts.seed);
  const events: AgentEvent[] = [];
  let eid = 0;
  let pid = 0;

  // Build an interleaved schedule: for each key we emit N supersessions in
  // order; the LAST value per key is the derived truth. We shuffle the order
  // of decision emissions across keys so overrides are spread through the run.
  const emissions: { key: string; value: string }[] = [];
  for (const key of opts.keys) {
    const pool = opts.valuePool[key] ?? [];
    for (let s = 0; s < opts.supersessionsPerKey; s += 1) {
      // allow value repeats but bias toward distinct values
      const value = pool[Math.floor(r() * pool.length)] ?? `${key}-v${s}`;
      emissions.push({ key, value });
    }
  }
  // Fisher-Yates shuffle with the seeded rng
  for (let i = emissions.length - 1; i > 0; i -= 1) {
    const j = Math.floor(r() * (i + 1));
    [emissions[i], emissions[j]] = [emissions[j]!, emissions[i]!];
  }

  for (const emission of emissions) {
    const template = PARAPHRASE[Math.floor(r() * PARAPHRASE.length)]!;
    events.push({
      id: `dec-${eid++}`,
      role: r() > 0.5 ? "assistant" : "user",
      content: template(emission.key, emission.value),
      // oracle-only: canonical op. Stripped before any strategy/judge sees it.
      annotations: [
        {
          id: `op-${emission.key}-${eid}`,
          kind: "decision",
          statement: `set ${emission.key} = ${emission.value}`,
        },
      ],
    });
    for (let n = 0; n < opts.noisePerDecision; n += 1) {
      events.push(noiseEvent(`noise-${pid++}`, r, opts.noiseWords));
    }
  }

  return { events, keys: [...opts.keys] };
}

// Derive truth from the ORACLE annotations (not visible text). The canonical
// op string is authored by the generator mechanically, and "last wins" is pure
// order. This is the ground truth for paraphrased trajectories.
export function deriveTruthFromAnnotations(
  events: AgentEvent[],
): Map<string, string> {
  const state = new Map<string, string>();
  // STRICT canonical form only. Anchored ^...$ so prose can never match; a
  // decision annotation that is NOT a clean `set key = value` is a generator
  // bug and throws loudly rather than silently contaminating truth (#7).
  const RE = /^set\s+([a-zA-Z0-9_.-]+)\s*=\s*(.+?)\s*$/;
  for (const event of events) {
    for (const ann of event.annotations ?? []) {
      if (ann.kind !== "decision") continue;
      const m = RE.exec(ann.statement.trim());
      if (!m || !m[1] || !m[2]) {
        throw new Error(
          `Malformed decision annotation on ${event.id}: ${JSON.stringify(ann.statement)} (expected "set key = value")`,
        );
      }
      state.set(m[1], m[2]);
    }
  }
  return state;
}

// Strip oracle annotations so strategies/judges see only natural text.
export function stripAnnotations(events: AgentEvent[]): AgentEvent[] {
  return events.map(({ annotations: _drop, ...rest }) => rest);
}
