import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { AnthropicCompactor } from "./compactors/anthropic";
import { FixtureCompactor } from "./compactors/fixture";
import { GitHubModelsCompactor } from "./compactors/github-models";
import { runBehavioralReplay } from "./evaluators/behavioral-replay";
import { evaluateMemoryIntegrity } from "./evaluators/memory-integrity";
import { evaluateRetention } from "./evaluators/retention";
import { FullContextStrategy } from "./strategies/full";
import { RollingSummaryStrategy } from "./strategies/rolling";
import { StructuredMemoryStrategy } from "./strategies/structured";
import { ThresholdSummaryStrategy } from "./strategies/threshold";
import { makeBudget } from "./tokens";
import type {
  AgentEvent,
  Compactor,
  ContextStrategy,
  ExperimentConfig,
  ExperimentResult,
  Probe,
  RunResult,
} from "./types";

interface RawFixture {
  name: string;
  description: string;
  events: Array<AgentEvent & { repeat?: number }>;
  probes: Probe[];
}

interface Fixture extends Omit<RawFixture, "events"> {
  events: AgentEvent[];
  oracleEvents: AgentEvent[];
}

const STRATEGIES = {
  full: () => new FullContextStrategy(),
  threshold: () => new ThresholdSummaryStrategy(),
  rolling: () => new RollingSummaryStrategy(),
  structured: () => new StructuredMemoryStrategy(),
} satisfies Record<
  ExperimentConfig["strategies"][number],
  () => ContextStrategy
>;

export async function loadConfig(path: string): Promise<ExperimentConfig> {
  return JSON.parse(await readFile(path, "utf8")) as ExperimentConfig;
}

async function loadFixture(
  configPath: string,
  fixturePath: string,
  scale: number,
): Promise<Fixture> {
  const absolute = resolve(dirname(configPath), "..", fixturePath);
  const fixture = JSON.parse(await readFile(absolute, "utf8")) as RawFixture;
  if (!Number.isInteger(scale) || scale < 1) {
    throw new Error(`fixtureScale must be a positive integer, got ${scale}`);
  }
  const oracleEvents = fixture.events.map(({ repeat, ...event }) => ({
    ...event,
    content: event.content.repeat(repeat ? repeat * scale : 1),
  }));
  const events = oracleEvents.map(
    ({ annotations: _annotations, ...event }) => event,
  );
  return { ...fixture, events, oracleEvents };
}

function githubModelsToken(): string {
  const token = process.env.GITHUB_MODELS_TOKEN ?? process.env.GITHUB_TOKEN;
  if (!token) {
    throw new Error(
      "GITHUB_MODELS_TOKEN or GITHUB_TOKEN is required for GitHub Models",
    );
  }
  return token;
}

function makeCompactor(
  config: ExperimentConfig,
  oracleEvents: AgentEvent[],
): Compactor {
  if (config.compactor === "fixture") return new FixtureCompactor(oracleEvents);
  if (config.compactor === "github-models") {
    return new GitHubModelsCompactor(
      githubModelsToken(),
      config.model ?? "openai/gpt-4.1-mini",
    );
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error(
      "ANTHROPIC_API_KEY is required when compactor is set to anthropic",
    );
  }
  return new AnthropicCompactor(
    apiKey,
    config.model ?? process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-6",
  );
}

interface RunExperimentOptions {
  existingRuns?: RunResult[];
  onProgress?: (result: ExperimentResult) => Promise<void>;
}

export async function runExperiment(
  configPath: string,
  options: RunExperimentOptions = {},
): Promise<ExperimentResult> {
  const absoluteConfig = resolve(configPath);
  const config = await loadConfig(absoluteConfig);
  const fixture = await loadFixture(
    absoluteConfig,
    config.fixture,
    config.fixtureScale ?? 1,
  );
  const runs: RunResult[] = [...(options.existingRuns ?? [])];
  const disclosure =
    config.compactor === "fixture"
      ? "Offline plumbing check using fixture annotations as an oracle. These scores are not model-quality benchmark results."
      : "Live semantic compaction run. Results apply only to the recorded model, fixture, prompts, and configuration.";
  const result = (): ExperimentResult => ({
    schemaVersion: 1,
    generatedAt: config.generatedAt ?? new Date().toISOString(),
    config,
    disclosure,
    runs,
  });

  const trials = config.trials ?? 1;
  if (!Number.isInteger(trials) || trials < 1) {
    throw new Error(`trials must be a positive integer, got ${trials}`);
  }

  for (const strategyId of config.strategies) {
    for (const activePercent of config.activePercents) {
      for (let trial = 1; trial <= trials; trial += 1) {
        const strategy = STRATEGIES[strategyId]();
        const alreadyComplete = runs.some(
          (run) =>
            run.strategy === strategy.name &&
            run.activePercent === activePercent &&
            run.trial === trial,
        );
        if (alreadyComplete) continue;

        const compactor = makeCompactor(config, fixture.oracleEvents);
        const budget = makeBudget(
          config.modelWindowTokens,
          activePercent,
          config.recentTailPercent,
        );
        let state = strategy.initialize();
        let peakContextTokens = 0;

        for (const event of fixture.events) {
          state = await strategy.ingest(state, event, budget, compactor);
          peakContextTokens = Math.max(
            peakContextTokens,
            strategy.render(state, budget).estimatedTokens,
          );
        }

        const rendered = strategy.render(state, budget);
        const probes = evaluateRetention(rendered, fixture.probes);
        const behavioralReplay = config.behavioralReplay
          ? await runBehavioralReplay({
              context: rendered,
              config: config.behavioralReplay,
              token: githubModelsToken(),
            })
          : null;
        runs.push({
          strategy: strategy.name,
          activePercent,
          trial,
          budget,
          finalContextTokens: rendered.estimatedTokens,
          peakContextTokens,
          exposedRawEvents: rendered.exposedEventIds.length,
          evictedEvents: state.evictedEventIds.length,
          compactionUsage: state.usage,
          probesPassed: probes.filter((probe) => probe.passed).length,
          probesTotal: probes.length,
          probes,
          memoryIntegrity: state.memory
            ? evaluateMemoryIntegrity(state.memory, fixture.oracleEvents)
            : null,
          behavioralReplay,
        });
        await options.onProgress?.(result());
      }
    }
  }

  return result();
}
