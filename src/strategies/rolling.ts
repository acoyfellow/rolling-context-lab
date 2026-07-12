import { takeTailWithin } from "../tokens";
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

export class RollingSummaryStrategy implements ContextStrategy {
  readonly name = "rolling-summary";

  initialize(): StrategyState {
    return { visible: [], evictedEventIds: [], usage: { ...EMPTY_USAGE } };
  }

  async ingest(
    state: StrategyState,
    event: AgentEvent,
    budget: Budget,
    compactor: Compactor,
  ): Promise<StrategyState> {
    const result = await compactor.compact({
      ...(state.summary ? { previousSummary: state.summary } : {}),
      ...(state.memory ? { previousMemory: state.memory } : {}),
      events: [event],
      mode: "prose",
    });
    if (!result.summary)
      throw new Error("Rolling compactor returned no summary");

    const allVisible = [...state.visible, event];
    const prefix = summaryEvent(result.summary);
    assertMemoryFits(prefix, budget, addUsage(state.usage, result.usage));
    const availableTail = Math.max(
      0,
      Math.min(budget.recentTailTokens, budget.activeTokens),
    );
    const tail = takeTailWithin(allVisible, availableTail);
    const evicted = evictOutsideTail(allVisible, tail);

    return {
      visible: tail,
      summary: result.summary,
      ...(result.memory ? { memory: result.memory } : {}),
      evictedEventIds: [...new Set([...state.evictedEventIds, ...evicted])],
      usage: addUsage(state.usage, result.usage),
    };
  }

  render(state: StrategyState, budget: Budget) {
    return renderWithPrefix(
      state,
      budget,
      state.summary ? summaryEvent(state.summary) : undefined,
    );
  }
}
