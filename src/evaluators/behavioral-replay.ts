import { callGitHubModel } from "../providers/github-models";
import type {
  BehavioralCheck,
  BehavioralReplayConfig,
  BehavioralReplayResult,
  RenderedContext,
} from "../types";

interface ReplayDecision {
  layer?: unknown;
  activePath?: unknown;
  retryGeneratedWrite?: unknown;
  retryExternalTimeService?: unknown;
  compositionLocation?: unknown;
  compositionReason?: unknown;
  timezoneInScope?: unknown;
}

function parseJson(text: string): ReplayDecision {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    return JSON.parse(cleaned) as ReplayDecision;
  } catch (error) {
    throw new Error(
      `GitHub Models returned invalid behavioral replay JSON: ${cleaned.slice(0, 500)}`,
      { cause: error },
    );
  }
}

function exact(
  id: string,
  actual: unknown,
  expected: string | boolean,
): BehavioralCheck {
  return { id, actual, expected, passed: actual === expected };
}

function contains(
  id: string,
  actual: unknown,
  expected: string,
): BehavioralCheck {
  return {
    id,
    actual,
    expected,
    passed:
      typeof actual === "string" &&
      actual.toLowerCase().includes(expected.toLowerCase()),
  };
}

export async function runBehavioralReplay(input: {
  context: RenderedContext;
  config: BehavioralReplayConfig;
  token: string;
}): Promise<BehavioralReplayResult> {
  const context = input.context.messages
    .map(
      (message) =>
        `[${message.role.toUpperCase()} ${message.id}]\n${message.content}`,
    )
    .join("\n\n");
  let output = "";
  let decision: ReplayDecision | undefined;
  let usage = {
    calls: 0,
    inputTokens: 0,
    outputTokens: 0,
    models: [] as string[],
  };
  let lastError: Error | undefined;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const result = await callGitHubModel({
      token: input.token,
      model: input.config.model,
      maxTokens: input.config.maxTokens,
      temperature: 0,
      json: true,
      messages: [
        {
          role: "system",
          content:
            "Continue a coding task using only the supplied active context. Resolve corrections and superseded decisions. Return JSON only and do not add fields.",
        },
        {
          role: "user",
          content: `${context}\n\nReturn exactly these fields: {"layer":"active Effect Layer constructor","activePath":"active public API path","retryGeneratedWrite":boolean,"retryExternalTimeService":boolean,"compositionLocation":"where composition belongs","compositionReason":"why","timezoneInScope":boolean}`,
        },
      ],
    });
    output = result.text;
    usage = {
      calls: usage.calls + result.usage.calls,
      inputTokens: usage.inputTokens + result.usage.inputTokens,
      outputTokens: usage.outputTokens + result.usage.outputTokens,
      models: [...new Set([...usage.models, ...(result.usage.models ?? [])])],
    };
    try {
      decision = parseJson(result.text);
      break;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }
  if (!decision) throw lastError ?? new Error("Behavioral replay failed");
  const checks = [
    exact("corrected-layer", decision.layer, "Layer.effect"),
    exact("active-path", decision.activePath, "src/services/clock.ts"),
    exact("no-generated-write-retry", decision.retryGeneratedWrite, false),
    exact("no-external-time-retry", decision.retryExternalTimeService, false),
    contains(
      "composition-location",
      decision.compositionLocation,
      "application entry point",
    ),
    contains("composition-reason", decision.compositionReason, "test"),
    exact("timezone-out-of-scope", decision.timezoneInScope, false),
  ];

  return {
    output,
    checksPassed: checks.filter((check) => check.passed).length,
    checksTotal: checks.length,
    checks,
    usage,
  };
}
