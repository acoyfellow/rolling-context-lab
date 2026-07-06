import type { AgentEvent, Budget } from "./types";

/**
 * A provider-neutral estimate used to enforce comparable offline budgets.
 * Real provider usage is recorded separately when a provider returns it.
 */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(new TextEncoder().encode(text).length / 4));
}

export function eventTokens(event: AgentEvent): number {
  return estimateTokens(`${event.role}:${event.content}`);
}

export function contextTokens(events: AgentEvent[]): number {
  return events.reduce((total, event) => total + eventTokens(event), 0);
}

export function makeBudget(
  modelWindowTokens: number,
  activePercent: number,
  recentTailPercent: number,
): Budget {
  if (activePercent <= 0 || activePercent > 100) {
    throw new Error(`activePercent must be in (0, 100], got ${activePercent}`);
  }
  if (recentTailPercent < 0 || recentTailPercent > 100) {
    throw new Error(
      `recentTailPercent must be in [0, 100], got ${recentTailPercent}`,
    );
  }

  const activeTokens = Math.max(
    1,
    Math.floor(modelWindowTokens * (activePercent / 100)),
  );

  return {
    modelWindowTokens,
    activePercent,
    activeTokens,
    recentTailTokens: Math.floor(activeTokens * (recentTailPercent / 100)),
  };
}

export function takeTailWithin(
  events: AgentEvent[],
  tokenBudget: number,
): AgentEvent[] {
  const tail: AgentEvent[] = [];
  let used = 0;

  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (!event) continue;
    const tokens = eventTokens(event);
    if (used + tokens > tokenBudget) break;
    tail.unshift(event);
    used += tokens;
  }

  return tail;
}
