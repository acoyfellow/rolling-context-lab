import { contextTokens, takeTailWithin } from "../tokens";
import type {
  AgentEvent,
  Budget,
  CompactionUsage,
  RenderedContext,
  StrategyState,
  StructuredMemory,
} from "../types";

export const EMPTY_USAGE: CompactionUsage = {
  calls: 0,
  inputTokens: 0,
  outputTokens: 0,
};

export class StrategyExecutionError extends Error {
  constructor(
    message: string,
    readonly usage: CompactionUsage,
  ) {
    super(message);
    this.name = "StrategyExecutionError";
  }
}

export function addUsage(
  left: CompactionUsage,
  right: CompactionUsage,
): CompactionUsage {
  const models = [
    ...new Set([...(left.models ?? []), ...(right.models ?? [])]),
  ];
  const cacheReadTokens =
    (left.cacheReadTokens ?? 0) + (right.cacheReadTokens ?? 0);
  const cacheWriteTokens =
    (left.cacheWriteTokens ?? 0) + (right.cacheWriteTokens ?? 0);
  return {
    calls: left.calls + right.calls,
    inputTokens: left.inputTokens + right.inputTokens,
    outputTokens: left.outputTokens + right.outputTokens,
    ...(cacheReadTokens > 0 ? { cacheReadTokens } : {}),
    ...(cacheWriteTokens > 0 ? { cacheWriteTokens } : {}),
    ...(models.length > 0 ? { models } : {}),
  };
}

export function summaryEvent(summary: string): AgentEvent {
  return {
    id: "rolling-summary",
    role: "system",
    content: `ROLLING MEMORY\n${summary}`,
  };
}

export function memoryEvent(memory: StructuredMemory): AgentEvent {
  return {
    id: "structured-memory",
    role: "system",
    content: `STRUCTURED MEMORY\n${JSON.stringify(memory, null, 2)}`,
  };
}

export function renderWithPrefix(
  state: StrategyState,
  budget: Budget,
  prefix?: AgentEvent,
): RenderedContext {
  const prefixTokens = prefix ? contextTokens([prefix]) : 0;
  const tailBudget = Math.max(
    0,
    Math.min(budget.recentTailTokens, budget.activeTokens - prefixTokens),
  );
  const tail = takeTailWithin(state.visible, tailBudget);
  const messages = prefix ? [prefix, ...tail] : tail;

  return {
    messages,
    estimatedTokens: contextTokens(messages),
    exposedEventIds: tail.map((event) => event.id),
  };
}

export function evictOutsideTail(
  events: AgentEvent[],
  tail: AgentEvent[],
): string[] {
  const retained = new Set(tail.map((event) => event.id));
  return events
    .filter((event) => !retained.has(event.id))
    .map((event) => event.id);
}

export function assertMemoryFits(
  prefix: AgentEvent,
  budget: Budget,
  usage: CompactionUsage = EMPTY_USAGE,
): void {
  const tokens = contextTokens([prefix]);
  if (tokens > budget.activeTokens) {
    throw new StrategyExecutionError(
      `Compacted memory (${tokens} estimated tokens) exceeds active budget (${budget.activeTokens})`,
      usage,
    );
  }
}
