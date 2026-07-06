import type {
  AgentEvent,
  MemoryIntegrityResult,
  StructuredMemory,
} from "../types";

export function evaluateMemoryIntegrity(
  memory: StructuredMemory,
  sourceEvents: AgentEvent[],
): MemoryIntegrityResult {
  const knownEvents = new Set(sourceEvents.map((event) => event.id));
  const annotations = sourceEvents.flatMap((event) => event.annotations ?? []);
  const expectedSuperseded = new Set(
    annotations
      .map((annotation) => annotation.supersedes)
      .filter((id): id is string => Boolean(id)),
  );

  return {
    unsupportedMemoryItems: memory.items
      .filter(
        (item) =>
          item.sourceEventIds.length === 0 ||
          item.sourceEventIds.some((id) => !knownEvents.has(id)),
      )
      .map((item) => item.id),
    supersessionErrors: memory.items
      .filter(
        (item) =>
          expectedSuperseded.has(item.id) && item.status !== "superseded",
      )
      .map((item) => item.id),
  };
}
