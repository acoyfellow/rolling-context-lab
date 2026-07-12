import type { AgentEvent } from "./types";

// Real-trajectory bridge (gate 2, fatal #4).
//
// A sanitized real session (fixtures/real/*.json) is a list of sanitized events
// including toolCalls with tool + target (redacted file path). Ground truth is
// DERIVED from action order, not authored:
//
//   history(path) = the ordered write/edit tools applied to that path.
//
// The bridge asks an independent judge to reconstruct action-history signatures
// from compacted context. This is deliberately narrower than semantic
// comprehension or current task-state understanding: it tests retention of
// mechanically checkable action history on sanitized real trajectory shapes.
// The recency baseline remains the floor; if keep-last-K wins, even that narrow
// retention result is explained by direct recency exposure.

export interface RealFixture {
  id: string;
  family: string;
  provenance: { sessionSha: string; date: string; source: string };
  eventCount: number;
  derivedFileState: Array<{ path: string; finalOp: string }>;
  events: Array<{
    id: string;
    role: "user" | "assistant" | "tool";
    kind: "text" | "toolCall" | "toolResult";
    tool?: string;
    target?: string;
    content: string;
  }>;
}

export interface RealProbe {
  id: string;
  path: string;
  operationSignature: string; // e.g. "write>edit>edit"
  candidatePaths: string[];
  touchCount: number;
  firstIndex: number;
  lastIndex: number;
  operationIndices: number[];
}

export interface RealProbeValidity {
  fixtureId: string;
  probes: number;
  independentTargets: number;
  fullContextRecovery: number;
  recencyVisibleRecovery: number;
  repeatedTouch: boolean;
  outsideRecencyTail: boolean;
  labelDiversity: { distinct: number; dominantShare: number };
}

const MIN_PROBES_PER_FIXTURE = 4;
const MAX_RECENCY_VISIBLE_RECOVERY = 0.4;
const MAX_DOMINANT_LABEL_SHARE = 0.4;
const MAX_PROBES_PER_SIGNATURE = 1;

export function aliasFixtureTargets(fx: RealFixture): RealFixture {
  const targets = [
    ...new Set(
      fx.events
        .map((event) => event.target)
        .filter((target): target is string => Boolean(target)),
    ),
  ];
  const aliases = new Map(
    targets.map((target, index) => [target, `<TARGET-${index + 1}>`]),
  );
  const pattern = new RegExp(
    targets
      .sort((left, right) => right.length - left.length)
      .map((target) => target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|"),
    "g",
  );
  const replaceTargets = (content: string): string =>
    targets.length === 0
      ? content
      : content.replace(pattern, (target) => aliases.get(target) ?? target);
  return {
    ...fx,
    derivedFileState: fx.derivedFileState.map((state) => ({
      ...state,
      path: aliases.get(state.path) ?? state.path,
    })),
    events: fx.events.map((event) => ({
      ...event,
      ...(event.target
        ? { target: aliases.get(event.target) ?? event.target }
        : {}),
      content: replaceTargets(event.content),
    })),
  };
}

export function toAgentEvents(fx: RealFixture): AgentEvent[] {
  return fx.events.map((e) => ({
    id: e.id,
    role: e.role === "tool" ? "tool" : e.role,
    content:
      e.kind === "toolCall"
        ? `${e.role === "assistant" ? "[action] " : ""}${e.tool ?? "tool"}${e.target ? `(target=${e.target})` : ""}\n${e.content}`
        : e.content,
  }));
}

// Derive mechanically checkable state probes from sanitized write/edit history.
// Each probe asks for the complete operation signature through a repeated touch,
// rather than the weak binary final-operation label. `recencyStartIndex` is the
// first event exposed by the no-comprehension recency baseline; probes ending
// there or later are excluded because their answer is directly visible.
export function deriveRealProbes(
  fx: RealFixture,
  recencyStartIndex = fx.events.length,
): RealProbe[] {
  const touches = new Map<
    string,
    Array<{ index: number; operation: string }>
  >();
  fx.events.forEach((event, index) => {
    if (
      event.kind === "toolCall" &&
      (event.tool === "write" || event.tool === "edit") &&
      event.target
    ) {
      const history = touches.get(event.target) ?? [];
      history.push({ index, operation: event.tool });
      touches.set(event.target, history);
    }
  });

  const probes: RealProbe[] = [];
  for (const [path, history] of touches) {
    // One probe per target. Prefixes from the same file are correlated and must
    // not be counted as independent evidence merely to satisfy a sample floor.
    if (history.length < 2 || history.at(-1)!.index >= recencyStartIndex) {
      continue;
    }
    probes.push({
      id: `${path}#history`,
      path,
      operationSignature: history.map((touch) => touch.operation).join(">"),
      candidatePaths: [],
      touchCount: history.length,
      firstIndex: history[0]!.index,
      lastIndex: history.at(-1)!.index,
      operationIndices: history.map((touch) => touch.index),
    });
  }
  // Cap identical answers deterministically. Otherwise a common short history
  // (for example write>edit) can dominate scoring and make guessing viable.
  // This selects from mechanically derived candidates only; it never invents
  // labels or consults fixture prose.
  const selected: RealProbe[] = [];
  const signatureCounts = new Map<string, number>();
  for (const probe of probes.sort((left, right) =>
    left.id.localeCompare(right.id),
  )) {
    const count = signatureCounts.get(probe.operationSignature) ?? 0;
    if (count >= MAX_PROBES_PER_SIGNATURE) continue;
    signatureCounts.set(probe.operationSignature, count + 1);
    selected.push(probe);
  }
  const selectedPaths = new Set(selected.map((probe) => probe.path));
  const allTargets = [
    ...new Set(
      fx.events
        .map((event) => event.target)
        .filter((target): target is string => Boolean(target)),
    ),
  ].sort();
  const independentDecoys = allTargets.filter(
    (target) => !selectedPaths.has(target),
  );
  const stableNumber = (value: string): number => {
    let hash = 2166136261;
    for (const char of value) {
      hash ^= char.charCodeAt(0);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  };
  return selected.map((probe, index) => {
    // Public probe IDs must not contain the answer-bearing target path.
    const id = `probe-${String(index + 1).padStart(3, "0")}`;
    // Decoys are not correct answers to sibling probes. This prevents a judge
    // from solving the batch as a one-to-one matching puzzle without context.
    const rank = (left: string, right: string) =>
      stableNumber(`${id}:${left}`) - stableNumber(`${id}:${right}`);
    const decoys = [...independentDecoys].sort(rank).slice(0, 3);
    if (decoys.length < 3) {
      decoys.push(
        ...[...selectedPaths]
          .filter((path) => path !== probe.path && !decoys.includes(path))
          .sort(rank)
          .slice(0, 3 - decoys.length),
      );
    }
    return {
      ...probe,
      id,
      candidatePaths: [probe.path, ...decoys].sort(
        (left, right) =>
          stableNumber(`${id}:option:${left}`) -
          stableNumber(`${id}:option:${right}`),
      ),
    };
  });
}

export function validateRealProbeValidity(
  fx: RealFixture,
  probes: RealProbe[],
  recencyVisibleEventIds: Set<string>,
): RealProbeValidity {
  const labelCounts = new Map<string, number>();
  let fullContextRecoverable = 0;
  let recencyRecoverable = 0;
  for (const probe of probes) {
    const referenced = probe.operationIndices.map((index) => fx.events[index]);
    const expectedOperations = probe.operationSignature.split(">");
    if (
      referenced.every(
        (event, index) =>
          event?.kind === "toolCall" &&
          event.target === probe.path &&
          event.tool === expectedOperations[index],
      )
    ) {
      fullContextRecoverable += 1;
    }
    if (
      referenced.every((event) => event && recencyVisibleEventIds.has(event.id))
    ) {
      recencyRecoverable += 1;
    }
    labelCounts.set(
      probe.operationSignature,
      (labelCounts.get(probe.operationSignature) ?? 0) + 1,
    );
  }
  const dominant = Math.max(0, ...labelCounts.values());
  return {
    fixtureId: fx.id,
    probes: probes.length,
    independentTargets: new Set(probes.map((probe) => probe.path)).size,
    fullContextRecovery:
      probes.length === 0 ? 0 : fullContextRecoverable / probes.length,
    recencyVisibleRecovery:
      probes.length === 0 ? 0 : recencyRecoverable / probes.length,
    repeatedTouch: probes.every((probe) => probe.touchCount >= 2),
    outsideRecencyTail: probes.every(
      (probe) =>
        probe.lastIndex < fx.events.length &&
        !recencyVisibleEventIds.has(fx.events[probe.lastIndex]!.id),
    ),
    labelDiversity: {
      distinct: labelCounts.size,
      dominantShare: probes.length === 0 ? 1 : dominant / probes.length,
    },
  };
}

export function assertRealProbeValidity(validity: RealProbeValidity): void {
  if (validity.fullContextRecovery !== 1)
    throw new Error(
      `${validity.fixtureId}: full-context recovery must be 100%`,
    );
  if (validity.recencyVisibleRecovery > MAX_RECENCY_VISIBLE_RECOVERY)
    throw new Error(
      `${validity.fixtureId}: recency-visible recovery must be <= 40%`,
    );
  if (validity.independentTargets < MIN_PROBES_PER_FIXTURE)
    throw new Error(
      `${validity.fixtureId}: requires at least ${MIN_PROBES_PER_FIXTURE} independent eligible targets`,
    );
  if (validity.probes < MIN_PROBES_PER_FIXTURE)
    throw new Error(
      `${validity.fixtureId}: requires at least ${MIN_PROBES_PER_FIXTURE} unique-history probes`,
    );
  if (!validity.repeatedTouch)
    throw new Error(
      `${validity.fixtureId}: every probe must be repeated-touch`,
    );
  if (!validity.outsideRecencyTail)
    throw new Error(
      `${validity.fixtureId}: every probe must be outside the recency tail`,
    );
  if (validity.labelDiversity.dominantShare > MAX_DOMINANT_LABEL_SHARE)
    throw new Error(`${validity.fixtureId}: dominant answer label exceeds 40%`);
}

export function parseJudgeJson(text: string): unknown {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    // Some providers add prose despite JSON instructions. Extract the first
    // balanced, syntactically valid JSON object without accepting malformed
    // structure or guessing at its contents.
  }
  for (
    let start = cleaned.indexOf("{");
    start >= 0;
    start = cleaned.indexOf("{", start + 1)
  ) {
    let depth = 0;
    let quoted = false;
    let escaped = false;
    for (let index = start; index < cleaned.length; index += 1) {
      const char = cleaned[index]!;
      if (quoted) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === '"') quoted = false;
        continue;
      }
      if (char === '"') quoted = true;
      else if (char === "{") depth += 1;
      else if (char === "}") {
        depth -= 1;
        if (depth !== 0) continue;
        try {
          return JSON.parse(cleaned.slice(start, index + 1));
        } catch {
          break;
        }
      }
    }
  }
  throw new Error("judge response contains no valid JSON object");
}

export function normalizeOperationHistoryAnswer(
  ops: Record<string, unknown>,
  expectedIds: string[],
): Record<string, string> {
  const keys = Object.keys(ops).sort();
  const expected = [...expectedIds].sort();
  if (JSON.stringify(keys) !== JSON.stringify(expected)) {
    throw new Error("judge response has missing or extra probe IDs");
  }
  return Object.fromEntries(
    Object.entries(ops).map(([id, value]) => {
      if (typeof value !== "string") {
        throw new Error(`judge response for ${id} is not a string`);
      }
      // Values such as "unknown" are valid judge outcomes and score as wrong;
      // they are not transport/parser failures that should be retried.
      return [id, value.trim()];
    }),
  );
}

// Score: identify which candidate target has each mechanically derived history.
export function scoreRealRecovery(
  probes: RealProbe[],
  answer: Record<string, string>,
): { recovered: number; total: number; detail: Record<string, boolean> } {
  const detail: Record<string, boolean> = {};
  let recovered = 0;
  for (const probe of probes) {
    const got = (answer[probe.id] ?? "").trim();
    const ok = got === probe.path;
    detail[probe.id] = ok;
    if (ok) recovered += 1;
  }
  return { recovered, total: probes.length, detail };
}
