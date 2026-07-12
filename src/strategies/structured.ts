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
  memoryEvent,
  renderWithPrefix,
} from "./helpers";

export class StructuredMemoryStrategy implements ContextStrategy {
  readonly name = "structured-memory";

  initialize(): StrategyState {
    return {
      visible: [],
      memory: { items: [] },
      evictedEventIds: [],
      usage: { ...EMPTY_USAGE },
    };
  }

  async ingest(
    state: StrategyState,
    event: AgentEvent,
    budget: Budget,
    compactor: Compactor,
  ): Promise<StrategyState> {
    const result = await compactor.compact({
      previousMemory: state.memory ?? { items: [] },
      events: [event],
      mode: "structured",
    });
    if (!result.memory)
      throw new Error("Structured compactor returned no memory");

    const allVisible = [...state.visible, event];
    const prefix = memoryEvent(result.memory);
    assertMemoryFits(prefix, budget, addUsage(state.usage, result.usage));
    const tail = takeTailWithin(allVisible, budget.recentTailTokens);
    const evicted = evictOutsideTail(allVisible, tail);

    return {
      visible: tail,
      memory: result.memory,
      evictedEventIds: [...new Set([...state.evictedEventIds, ...evicted])],
      usage: addUsage(state.usage, result.usage),
    };
  }

  render(state: StrategyState, budget: Budget) {
    return renderWithPrefix(
      state,
      budget,
      state.memory ? memoryEvent(state.memory) : undefined,
    );
  }
}
