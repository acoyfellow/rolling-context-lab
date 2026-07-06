import { contextTokens } from "../tokens";
import type {
  AgentEvent,
  Budget,
  Compactor,
  ContextStrategy,
  RenderedContext,
  StrategyState,
} from "../types";
import { EMPTY_USAGE } from "./helpers";

export class FullContextStrategy implements ContextStrategy {
  readonly name = "full-context";

  initialize(): StrategyState {
    return { visible: [], evictedEventIds: [], usage: { ...EMPTY_USAGE } };
  }

  async ingest(
    state: StrategyState,
    event: AgentEvent,
    _budget: Budget,
    _compactor: Compactor,
  ): Promise<StrategyState> {
    return { ...state, visible: [...state.visible, event] };
  }

  render(state: StrategyState, _budget: Budget): RenderedContext {
    return {
      messages: state.visible,
      estimatedTokens: contextTokens(state.visible),
      exposedEventIds: state.visible.map((event) => event.id),
    };
  }
}
