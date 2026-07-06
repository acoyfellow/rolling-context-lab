import { estimateTokens } from "../tokens";
import type {
  Annotation,
  AgentEvent,
  CompactionRequest,
  CompactionResult,
  Compactor,
  MemoryItem,
  StructuredMemory,
} from "../types";

function activeAnnotations(request: CompactionRequest): MemoryItem[] {
  const byId = new Map<string, MemoryItem>();

  for (const item of request.previousMemory?.items ?? []) {
    byId.set(item.id, { ...item, sourceEventIds: [...item.sourceEventIds] });
  }

  for (const event of request.events) {
    for (const annotation of event.annotations ?? []) {
      if (annotation.supersedes) {
        const prior = byId.get(annotation.supersedes);
        if (prior) byId.set(prior.id, { ...prior, status: "superseded" });
      }
      byId.set(annotation.id, toMemoryItem(annotation, event.id));
    }
  }

  return [...byId.values()];
}

function toMemoryItem(annotation: Annotation, eventId: string): MemoryItem {
  return {
    ...annotation,
    sourceEventIds: [eventId],
    status: "active",
  };
}

function prose(memory: StructuredMemory): string {
  const active = memory.items.filter((item) => item.status === "active");
  return (
    active
      .map(
        (item) =>
          `[${item.kind.toUpperCase()} ${item.id}] ${item.statement} (source: ${item.sourceEventIds.join(", ")})`,
      )
      .join("\n") || "[No durable state extracted]"
  );
}

/**
 * Oracle compactor for fixture and plumbing tests only. It reads fixture
 * annotations that a production compactor would not receive.
 */
export class FixtureCompactor implements Compactor {
  readonly name = "fixture-oracle";
  private readonly oracleById: Map<string, AgentEvent>;

  constructor(oracleEvents: AgentEvent[] = []) {
    this.oracleById = new Map(oracleEvents.map((event) => [event.id, event]));
  }

  async compact(request: CompactionRequest): Promise<CompactionResult> {
    const oracleRequest = {
      ...request,
      events: request.events.map(
        (event) => this.oracleById.get(event.id) ?? event,
      ),
    };
    const memory = { items: activeAnnotations(oracleRequest) };
    const summary = prose(memory);
    const input = `${request.previousSummary ?? ""}\n${request.events
      .map((event) => event.content)
      .join("\n")}`;

    return {
      summary,
      memory,
      usage: {
        calls: 1,
        inputTokens: estimateTokens(input),
        outputTokens: estimateTokens(summary),
      },
    };
  }
}
