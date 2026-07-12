import { contextTokens, takeTailWithin } from "../tokens";
import type {
  AgentEvent,
  Budget,
  Compactor,
  ContextStrategy,
  RenderedContext,
  StrategyState,
} from "../types";
import { EMPTY_USAGE } from "./helpers";

// Recency baseline (mandated by receipt-06 FATAL #2).
//
// ZERO comprehension. It keeps only the most recent events that fit the active
// budget and drops everything else — no compaction model call, no summary, no
// understanding of supersession. It exists as a FLOOR: if a "smart" strategy
// cannot beat this dumb heuristic, that strategy's score is explained by
// recency, not by retention/comprehension.
//
// This is the null hypothesis made executable.
export class RecencyBaselineStrategy implements ContextStrategy {
  readonly name = "recency-baseline";

  initialize(): StrategyState {
    return { visible: [], evictedEventIds: [], usage: { ...EMPTY_USAGE } };
  }

  async ingest(
    state: StrategyState,
    event: AgentEvent,
    _budget: Budget,
    _compactor: Compactor,
  ): Promise<StrategyState> {
    // Keep appending; truncation happens at render time. No model calls ever.
    return { ...state, visible: [...state.visible, event] };
  }

  render(state: StrategyState, budget: Budget): RenderedContext {
    const tail = takeTailWithin(state.visible, budget.activeTokens);
    return {
      messages: tail,
      estimatedTokens: contextTokens(tail),
      exposedEventIds: tail.map((event) => event.id),
    };
  }
}
