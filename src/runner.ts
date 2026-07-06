import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { AnthropicCompactor } from "./compactors/anthropic";
import { FixtureCompactor } from "./compactors/fixture";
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
): Promise<Fixture> {
  const absolute = resolve(dirname(configPath), "..", fixturePath);
  const fixture = JSON.parse(await readFile(absolute, "utf8")) as RawFixture;
  return {
    ...fixture,
    events: fixture.events.map(({ repeat = 1, ...event }) => ({
      ...event,
      content: event.content.repeat(repeat),
    })),
  };
}

function makeCompactor(config: ExperimentConfig): Compactor {
  if (config.compactor === "fixture") return new FixtureCompactor();

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error(
      "ANTHROPIC_API_KEY is required when compactor is set to anthropic",
    );
  }
  return new AnthropicCompactor(
    apiKey,
    process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-6",
  );
}

export async function runExperiment(
  configPath: string,
): Promise<ExperimentResult> {
  const absoluteConfig = resolve(configPath);
  const config = await loadConfig(absoluteConfig);
  const fixture = await loadFixture(absoluteConfig, config.fixture);
  const runs: RunResult[] = [];

  for (const strategyId of config.strategies) {
    for (const activePercent of config.activePercents) {
      const strategy = STRATEGIES[strategyId]();
      const compactor = makeCompactor(config);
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
      runs.push({
        strategy: strategy.name,
        activePercent,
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
          ? evaluateMemoryIntegrity(state.memory, fixture.events)
          : null,
      });
    }
  }

  return {
    schemaVersion: 1,
    generatedAt: config.generatedAt ?? new Date().toISOString(),
    config,
    disclosure:
      config.compactor === "fixture"
        ? "Offline plumbing check using fixture annotations as an oracle. These scores are not model-quality benchmark results."
        : "Live semantic compaction run. Results apply only to the recorded model, fixture, prompts, and configuration.",
    runs,
  };
}
