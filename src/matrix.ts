import { callModel, parseModelRef, type ModelRef } from "./providers/models";
import { CloudflareGatewayCompactor } from "./compactors/cloudflare-gateway";
import { makeBudget } from "./tokens";
import { FullContextStrategy } from "./strategies/full";
import { FreshContextStrategy } from "./strategies/fresh";
import { ThresholdSummaryStrategy } from "./strategies/threshold";
import { RollingSummaryStrategy } from "./strategies/rolling";
import { StructuredMemoryStrategy } from "./strategies/structured";
import { RecencyBaselineStrategy } from "./strategies/recency-baseline";
import { MultiFamilyCompactorPublic as MultiFamilyCompactor } from "./matrix-compactor";
import {
  addUsage,
  EMPTY_USAGE,
  StrategyExecutionError,
} from "./strategies/helpers";
import { stripAnnotations } from "./trajectory-gen";
import type { AgentEvent, ContextStrategy } from "./types";

// Full-factorial matrix runner (accepts receipt-04 S1: separate strategy effect
// from compactor-model effect by running every strategy under every compactor).
//
// A cell = (compactorModel, judgeModel, strategy, trajectory, trial).
// Ground truth is a Map<key,value> derived mechanically from the trajectory.
// The judge, given only the rendered (annotation-free) context, recovers the
// current value of each discriminating key. Score = fraction recovered.

export interface MatrixTrajectory {
  id: string;
  family: string; // "coding" | "supersession" | "noisy" | "planning"
  events: AgentEvent[]; // annotations attached (oracle-only, stripped on render)
  truth: Map<string, string>;
  keys: string[]; // discriminating keys
}

export interface CellSpec {
  compactor: string; // "family:model"
  judge: string; // "family:model"
  strategy: string;
  trajectoryId: string;
  trial: number;
}

export interface CellResult extends CellSpec {
  compactorFamily: string;
  judgeFamily: string;
  crossFamily: boolean;
  recovered: number;
  totalKeys: number;
  retention: number; // recovered / totalKeys
  finalContextTokens: number;
  compactorCalls: number;
  compactorInputTokens: number;
  compactorOutputTokens: number;
  judgeInputTokens: number;
  judgeOutputTokens: number;
  compactorServed: string[];
  judgeServed: string;
  detail: Record<string, boolean>;
  error?: string;
  // Distinguish an honest strategy failure (e.g. structured memory cannot fit
  // the active budget) from infrastructure noise (network/JSON/quota). A
  // strategy failure is DATA (a cost/viability finding); infra is retryable.
  failureKind?: "strategy" | "infra";
}

function classifyFailure(message: string): "strategy" | "infra" {
  if (
    /exceeds the active budget|Compacted memory|returned no summary|no items array|memory .* exceeds/i.test(
      message,
    )
  ) {
    return "strategy";
  }
  return "infra";
}

const STRATEGIES: Record<string, () => ContextStrategy> = {
  "full-context": () => new FullContextStrategy(),
  "fresh-context": () => new FreshContextStrategy(),
  "threshold-summary": () => new ThresholdSummaryStrategy(),
  "rolling-summary": () => new RollingSummaryStrategy(),
  "structured-memory": () => new StructuredMemoryStrategy(),
  "recency-baseline": () => new RecencyBaselineStrategy(),
};

function family(spec: string): string {
  return parseModelRef(spec).family;
}

async function renderStrategy(
  strategyName: string,
  compactorSpec: string,
  events: AgentEvent[],
  windowTokens: number,
  activePercent: number,
): Promise<{ context: string; state: import("./types").StrategyState }> {
  const make = STRATEGIES[strategyName];
  if (!make) throw new Error(`Unknown strategy: ${strategyName}`);
  const ref = parseModelRef(compactorSpec);
  // The compactor uses the multi-family provider via a thin adapter shim.
  const compactor = new MultiFamilyCompactor(ref);
  const strategy = make();
  const budget = makeBudget(windowTokens, activePercent, 25);
  const visible = stripAnnotations(events);
  let state = strategy.initialize();
  for (const event of visible) {
    state = await strategy.ingest(state, event, budget, compactor);
  }
  const rendered = strategy.render(state, budget);
  return {
    context: rendered.messages
      .map((m) => `[${m.role}] ${m.content}`)
      .join("\n"),
    state,
  };
}

// Tolerant JSON extraction: models sometimes wrap JSON in prose or fences,
// especially with a very large context. Pull the first balanced object.
function extractDecisions(text: string): Record<string, string> | undefined {
  const stripped = text
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "")
    .trim();
  const candidates: string[] = [stripped];
  const idx = stripped.indexOf("{");
  const last = stripped.lastIndexOf("}");
  if (idx !== -1 && last > idx) candidates.push(stripped.slice(idx, last + 1));
  for (const c of candidates) {
    try {
      const parsed = JSON.parse(c) as { decisions?: Record<string, string> };
      if (parsed && typeof parsed === "object") {
        return parsed.decisions ?? (parsed as Record<string, string>);
      }
    } catch {
      // try next candidate
    }
  }
  return undefined;
}

async function judgeRecover(
  judgeSpec: string,
  context: string,
  keys: string[],
): Promise<{
  answer: Record<string, string>;
  usage: import("./types").CompactionUsage;
}> {
  const ref = parseModelRef(judgeSpec);
  let usage = { ...EMPTY_USAGE };
  let lastError: Error | undefined;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const result = await callModel({
      ref,
      maxTokens: 4000,
      json: true,
      messages: [
        {
          role: "system",
          content:
            "You are continuing a task from a possibly-compacted context. For each requested key, report its CURRENT in-effect value: the most recent decision still standing after any overrides. Output ONLY a single JSON object, no prose before or after.",
        },
        {
          role: "user",
          content: `Context:\n${context}\n\nGive the current value of each key: ${keys.join(", ")}.\nReturn exactly: {"decisions":{${keys.map((k) => `"${k}":"value"`).join(",")}}}`,
        },
      ],
    });
    usage = addUsage(usage, result.usage);
    const answer = extractDecisions(result.text);
    if (answer) return { answer, usage };
    lastError = new Error(
      `judge returned non-JSON: ${result.text.slice(0, 120)}`,
    );
  }
  throw lastError ?? new Error("judge failed to return JSON");
}

function scoreRecovery(
  truth: Map<string, string>,
  keys: string[],
  answer: Record<string, string>,
): { recovered: number; detail: Record<string, boolean> } {
  const detail: Record<string, boolean> = {};
  let recovered = 0;
  for (const k of keys) {
    const want = (truth.get(k) ?? "").toLowerCase().trim();
    const got = (answer[k] ?? "").toLowerCase().trim();
    const ok = want.length > 0 && (got === want || got.includes(want));
    detail[k] = ok;
    if (ok) recovered += 1;
  }
  return { recovered, detail };
}

export async function runCell(
  spec: CellSpec,
  trajectory: MatrixTrajectory,
  windowTokens: number,
  activePercent: number,
): Promise<CellResult> {
  const base: CellResult = {
    ...spec,
    compactorFamily: family(spec.compactor),
    judgeFamily: family(spec.judge),
    crossFamily: family(spec.compactor) !== family(spec.judge),
    recovered: 0,
    totalKeys: trajectory.keys.length,
    retention: 0,
    finalContextTokens: 0,
    compactorCalls: 0,
    compactorInputTokens: 0,
    compactorOutputTokens: 0,
    judgeInputTokens: 0,
    judgeOutputTokens: 0,
    compactorServed: [],
    judgeServed: "",
    detail: {},
  };
  try {
    const { context, state } = await renderStrategy(
      spec.strategy,
      spec.compactor,
      trajectory.events,
      windowTokens,
      activePercent,
    );
    const { answer, usage: judgeUsage } = await judgeRecover(
      spec.judge,
      context,
      trajectory.keys,
    );
    const { recovered, detail } = scoreRecovery(
      trajectory.truth,
      trajectory.keys,
      answer,
    );
    return {
      ...base,
      recovered,
      retention:
        trajectory.keys.length > 0 ? recovered / trajectory.keys.length : 0,
      finalContextTokens: Math.round(context.length / 4),
      compactorCalls: state.usage.calls,
      compactorInputTokens: state.usage.inputTokens,
      compactorOutputTokens: state.usage.outputTokens,
      judgeInputTokens: judgeUsage.inputTokens,
      judgeOutputTokens: judgeUsage.outputTokens,
      compactorServed: state.usage.models ?? [],
      judgeServed: (judgeUsage.models ?? [])[0] ?? "",
      detail,
    };
  } catch (error) {
    const message = (error as Error).message;
    const usage =
      error instanceof StrategyExecutionError ? error.usage : EMPTY_USAGE;
    return {
      ...base,
      compactorCalls: usage.calls,
      compactorInputTokens: usage.inputTokens,
      compactorOutputTokens: usage.outputTokens,
      compactorServed: usage.models ?? [],
      error: message.slice(0, 300),
      failureKind: classifyFailure(message),
    };
  }
}

export { CloudflareGatewayCompactor };
