import { describe, expect, test } from "bun:test";
import { FixtureCompactor } from "../src/compactors/fixture";
import { RollingSummaryStrategy } from "../src/strategies/rolling";
import { StrategyExecutionError } from "../src/strategies/helpers";
import { StructuredMemoryStrategy } from "../src/strategies/structured";
import { makeBudget } from "../src/tokens";
import type { AgentEvent, ContextStrategy } from "../src/types";

const events: AgentEvent[] = [
  {
    id: "old",
    role: "user",
    content: "Remember the cobalt constraint. ".repeat(20),
    annotations: [
      {
        id: "constraint-cobalt",
        kind: "constraint",
        statement: "The constraint is cobalt.",
      },
    ],
  },
  {
    id: "new",
    role: "user",
    content: "Continue with the current task.",
  },
];

async function run(strategy: ContextStrategy) {
  const budget = makeBudget(1000, 20, 10);
  const compactor = new FixtureCompactor();
  let state = strategy.initialize();
  for (const event of events) {
    state = await strategy.ingest(state, event, budget, compactor);
  }
  return { state, rendered: strategy.render(state, budget) };
}

describe("bounded strategies", () => {
  for (const strategy of [
    new RollingSummaryStrategy(),
    new StructuredMemoryStrategy(),
  ]) {
    test(`${strategy.name} preserves state without exposing evicted raw events`, async () => {
      const { state, rendered } = await run(strategy);
      expect(rendered.estimatedTokens).toBeLessThanOrEqual(200);
      expect(
        rendered.messages.map((event) => event.content).join("\n"),
      ).toContain("cobalt");
      expect(rendered.exposedEventIds).not.toContain("old");
      expect(state.evictedEventIds).toContain("old");
    });
  }

  test("a footprint failure preserves compactor usage", async () => {
    const strategy = new StructuredMemoryStrategy();
    const budget = makeBudget(1000, 1, 1);
    const compactor = new FixtureCompactor();

    try {
      await strategy.ingest(
        strategy.initialize(),
        events[0]!,
        budget,
        compactor,
      );
      throw new Error("expected strategy to exceed the budget");
    } catch (error) {
      expect(error).toBeInstanceOf(StrategyExecutionError);
      expect((error as StrategyExecutionError).usage.calls).toBe(1);
      expect(
        (error as StrategyExecutionError).usage.inputTokens,
      ).toBeGreaterThan(0);
      expect(
        (error as StrategyExecutionError).usage.outputTokens,
      ).toBeGreaterThan(0);
    }
  });
});
