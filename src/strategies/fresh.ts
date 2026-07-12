import { contextTokens } from "../tokens";
import type {
  AgentEvent,
  Budget,
  Compactor,
  ContextStrategy,
  RenderedContext,
  StrategyState,
} from "../types";
import {
  addUsage,
  assertMemoryFits,
  EMPTY_USAGE,
  summaryEvent,
} from "./helpers";

// Fresh-context / checkpoint-loop control (gate 3 rival architecture).
//
// This models the "Ralph"-style loop: don't preserve one growing conversation.
// Externalize task state to a compact checkpoint, then DISCARD raw history and
// continue. The distinguishing property vs threshold-summary is that it keeps
// NO recent raw tail — after a checkpoint, only the checkpoint survives, as if
// a fresh agent restarted from a progress note. This is the strongest test of
// "can externalized state alone carry the task" without any raw recency.
export class FreshContextStrategy implements ContextStrategy {
  readonly name = "fresh-context";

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
    const prefix = state.summary ? summaryEvent(state.summary) : undefined;
    const projected =
      contextTokens(allVisible) + (prefix ? contextTokens([prefix]) : 0);

    if (projected <= budget.activeTokens) {
      return { ...state, visible: allVisible };
    }

    // Checkpoint EVERYTHING currently visible into the note, then reset raw to
    // empty (fresh restart). No tail retained.
    const result = await compactor.compact({
      ...(state.summary ? { previousSummary: state.summary } : {}),
      events: allVisible,
      mode: "prose",
    });
    if (!result.summary)
      throw new Error("Fresh-context compactor returned no summary");
    assertMemoryFits(
      summaryEvent(result.summary),
      budget,
      addUsage(state.usage, result.usage),
    );

    return {
      visible: [],
      summary: result.summary,
      evictedEventIds: [
        ...new Set([
          ...state.evictedEventIds,
          ...allVisible.map((item) => item.id),
        ]),
      ],
      usage: addUsage(state.usage, result.usage),
    };
  }

  render(state: StrategyState, _budget: Budget): RenderedContext {
    const prefix = state.summary ? [summaryEvent(state.summary)] : [];
    const messages = [...prefix, ...state.visible];
    return {
      messages,
      estimatedTokens: contextTokens(messages),
      exposedEventIds: state.visible.map((event) => event.id),
    };
  }
}
