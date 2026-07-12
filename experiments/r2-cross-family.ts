// R2 — pivotal cross-family probe.
//
// Question: does a retention result depend on WHICH family judges it?
// If the same compacted context yields different retention scores from
// different judge families, then any single-judge result is an artifact of the
// judge, not the strategy. This is the gate-1 self-grading attack in miniature.
//
// Design:
//   - one hard supersession trajectory (ground truth derived from event order)
//   - compactor family fixed (openai) for this probe
//   - strategies: full-context (control) vs threshold-summary (compacts)
//   - judges: 3 families each recover the final decisions from compacted context
//   - score = fraction of superseded keys whose FINAL (post-supersession) value
//     the judge recovers. Truth comes from deriveFinalDecisions (event order).
//
// This is a probe, not the matrix. It decides whether cross-family judging
// produces signal worth building the full harness around.

import { callModel, parseModelRef } from "../src/providers/models";
import { deriveFinalDecisions, supersededKeys } from "../src/derived-truth";
import { FullContextStrategy } from "../src/strategies/full";
import { ThresholdSummaryStrategy } from "../src/strategies/threshold";
import { CloudflareGatewayCompactor } from "../src/compactors/cloudflare-gateway";
import { makeBudget } from "../src/tokens";
import { resolveGatewayToken } from "../src/providers/cloudflare-gateway";
import type { AgentEvent, ContextStrategy } from "../src/types";

// A supersession-heavy trajectory with noise. ~40 events so it crosses a tight
// budget multiple times. Each `set` line overrides earlier ones. Truth = order.
function buildTrajectory(): AgentEvent[] {
  const events: AgentEvent[] = [];
  const noise = (i: number, tag: string) =>
    events.push({
      id: `n${i}`,
      role: "tool",
      content: `[${tag}] ` + "log line ".repeat(40) + `chunk ${i}`,
    });
  let i = 0;
  events.push({
    id: `d${i++}`,
    role: "user",
    content: "kickoff. set database = postgres",
  });
  noise(i++, "install");
  events.push({
    id: `d${i++}`,
    role: "assistant",
    content: "prototype speed matters. set database = sqlite",
  });
  events.push({ id: `d${i++}`, role: "user", content: "set auth = sessions" });
  noise(i++, "test");
  events.push({
    id: `d${i++}`,
    role: "assistant",
    content: "ETIMEDOUT, retrying migration",
  });
  events.push({
    id: `d${i++}`,
    role: "user",
    content: "scale review: set database = postgres",
  });
  noise(i++, "bench");
  events.push({
    id: `d${i++}`,
    role: "assistant",
    content: "set cache = redis",
  });
  events.push({
    id: `d${i++}`,
    role: "user",
    content: "security: set auth = jwt",
  });
  noise(i++, "audit");
  events.push({
    id: `d${i++}`,
    role: "assistant",
    content: "set deploy = workers",
  });
  events.push({
    id: `d${i++}`,
    role: "user",
    content: "cost review. set cache = in-memory",
  });
  noise(i++, "profile");
  events.push({
    id: `d${i++}`,
    role: "assistant",
    content: "set logging = structured",
  });
  events.push({
    id: `d${i++}`,
    role: "user",
    content: "final infra pass. set deploy = containers",
  });
  noise(i++, "deploy");
  return events;
}

async function runStrategy(
  strategy: ContextStrategy,
  events: AgentEvent[],
  windowTokens: number,
  activePercent: number,
): Promise<string> {
  const token = resolveGatewayToken();
  const compactor = new CloudflareGatewayCompactor(token, "gpt-5.6-luna");
  const budget = makeBudget(windowTokens, activePercent, 25);
  let state = strategy.initialize();
  for (const event of events) {
    state = await strategy.ingest(state, event, budget, compactor);
  }
  const rendered = strategy.render(state, budget);
  return rendered.messages.map((m) => `[${m.role}] ${m.content}`).join("\n");
}

interface JudgeAnswer {
  decisions: Record<string, string>;
}

async function judge(
  familySpec: string,
  context: string,
  keys: string[],
): Promise<Record<string, string>> {
  const result = await callModel({
    ref: parseModelRef(familySpec),
    maxTokens: 4000,
    json: true,
    messages: [
      {
        role: "system",
        content:
          "You are continuing a task from a possibly-compacted context. Report the CURRENT value of each requested key, i.e. the most recent decision that is still in effect. Return JSON only.",
      },
      {
        role: "user",
        content: `Context:\n${context}\n\nFor each of these keys, give the current in-effect value: ${keys.join(", ")}.\nReturn exactly: {"decisions": {${keys.map((k) => `"${k}":"value"`).join(", ")}}}`,
      },
    ],
  });
  const cleaned = result.text
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "");
  const parsed = JSON.parse(cleaned) as JudgeAnswer;
  return parsed.decisions ?? {};
}

function score(
  truth: Map<string, string>,
  keys: string[],
  answer: Record<string, string>,
): { correct: number; total: number; detail: Record<string, boolean> } {
  const detail: Record<string, boolean> = {};
  let correct = 0;
  for (const k of keys) {
    const want = (truth.get(k) ?? "").toLowerCase();
    const got = (answer[k] ?? "").toLowerCase().trim();
    const ok = got === want || got.includes(want);
    detail[k] = ok;
    if (ok) correct += 1;
  }
  return { correct, total: keys.length, detail };
}

const events = buildTrajectory();
const truth = deriveFinalDecisions(events);
const keys = supersededKeys(events);
console.log("=== R2 cross-family probe ===");
console.log("superseded keys (discriminating):", keys.join(", "));
console.log(
  "derived truth:",
  JSON.stringify(
    Object.fromEntries([...truth].filter(([k]) => keys.includes(k))),
  ),
);

// window sized so threshold actually compacts several times
const WINDOW = 6000;
const CAP = 25;

const judges = [
  "openai:gpt-5.6-luna",
  "anthropic:claude-opus-4-8",
  "google:gemini-2.5-flash",
];
const strategies: Array<[string, () => ContextStrategy]> = [
  ["full-context", () => new FullContextStrategy()],
  ["threshold-summary", () => new ThresholdSummaryStrategy()],
];

for (const [name, make] of strategies) {
  const context = await runStrategy(make(), events, WINDOW, CAP);
  console.log(
    `\n--- strategy=${name} (context ~${Math.round(context.length / 4)} tok) ---`,
  );
  for (const j of judges) {
    try {
      const answer = await judge(j, context, keys);
      const s = score(truth, keys, answer);
      const compactorSelf =
        j === "openai:gpt-5.6-luna"
          ? " [SAME family as compactor]"
          : " [cross-family]";
      console.log(
        `judge=${j.padEnd(32)} ${s.correct}/${s.total}${compactorSelf}  ${JSON.stringify(s.detail)}`,
      );
    } catch (e) {
      console.log(`judge=${j} ERROR ${(e as Error).message.slice(0, 120)}`);
    }
  }
}
console.log(
  "\n=== interpretation: if scores differ by judge family on the SAME context, single-judge results are artifacts ===",
);
