import { contextTokens, takeTailWithin } from "../tokens";
import type {
  AgentEvent,
  Budget,
  Compactor,
  ContextStrategy,
  StrategyState,
} from "../types";
import {
  addUsage,
  assertMemoryFits,
  EMPTY_USAGE,
  evictOutsideTail,
  renderWithPrefix,
  summaryEvent,
} from "./helpers";

export class ThresholdSummaryStrategy implements ContextStrategy {
  readonly name = "threshold-summary";

  initialize(): StrategyState {
    return { visible: [], evictedEventIds: [], usage: { ...EMPTY_USAGE } };
  }

  async ingest(
    state: StrategyState,
    event: AgentEvent,
    budget: Budget,
    compactor: Compactor,
  ): Promise<StrategyState> {
    const allVisible = [...state.visible, event];
    const existingPrefix = state.summary
      ? summaryEvent(state.summary)
      : undefined;
    const projectedTokens =
      contextTokens(allVisible) +
      (existingPrefix ? contextTokens([existingPrefix]) : 0);

    if (projectedTokens <= budget.activeTokens) {
      return { ...state, visible: allVisible };
    }

    const tail = takeTailWithin(allVisible, budget.recentTailTokens);
    const tailIds = new Set(tail.map((item) => item.id));
    const compacted = allVisible.filter((item) => !tailIds.has(item.id));
    const result = await compactor.compact({
      ...(state.summary ? { previousSummary: state.summary } : {}),
      ...(state.memory ? { previousMemory: state.memory } : {}),
      events: compacted,
      mode: "prose",
    });
    if (!result.summary)
      throw new Error("Threshold compactor returned no summary");
    assertMemoryFits(
      summaryEvent(result.summary),
      budget,
      addUsage(state.usage, result.usage),
    );

    return {
      visible: tail,
      summary: result.summary,
      ...(result.memory ? { memory: result.memory } : {}),
      evictedEventIds: [
        ...new Set([
          ...state.evictedEventIds,
          ...evictOutsideTail(allVisible, tail),
        ]),
      ],
      usage: addUsage(state.usage, result.usage),
    };
  }

  render(state: StrategyState, budget: Budget) {
    if (!state.summary) {
      return {
        messages: state.visible,
        estimatedTokens: contextTokens(state.visible),
        exposedEventIds: state.visible.map((event) => event.id),
      };
    }
    return renderWithPrefix(state, budget, summaryEvent(state.summary));
  }
}
