import { callModel, type ModelRef } from "./providers/models";
import { addUsage, EMPTY_USAGE } from "./strategies/helpers";
import type {
  CompactionRequest,
  CompactionResult,
  Compactor,
  StructuredMemory,
} from "./types";

// Compactor that routes through any model family (openai/anthropic/google) via
// the unified provider. Shared by the matrix runner and the real-bridge
// experiment so strategy behavior is identical across both.

const STRUCTURED_INSTRUCTION = `Update a bounded working memory from the previous memory and new events. Return one JSON object exactly: {"items":[{"id":"stable-id","kind":"goal|file|constraint|decision|correction|failure|unresolved|completion","statement":"concise fact","sourceEventIds":["id"],"status":"active|superseded","supersedes":"optional-id"}]}. Preserve corrections, superseded decisions (keep old as superseded, new as active), negative constraints, provenance. Never invent facts. Include all still-relevant prior items.`;
const PROSE_INSTRUCTION = `Update a compact continuation summary from the previous summary and new events. Preserve goals, current decisions, superseded/overridden decisions clearly marked, corrections, and unresolved questions. When a later event overrides an earlier decision, record the CURRENT value and mark the old one superseded. Never invent facts. Return only the summary.`;

export class MultiFamilyCompactorPublic implements Compactor {
  readonly name: string;
  constructor(private readonly ref: ModelRef) {
    this.name = `${ref.family}:${ref.model}`;
  }
  async compact(request: CompactionRequest): Promise<CompactionResult> {
    const structured = request.mode === "structured";
    const previous = structured
      ? (request.previousMemory ?? { items: [] })
      : (request.previousSummary ?? "");
    const events = request.events.map(({ id, role, content }) => ({
      id,
      role,
      content,
    }));
    let usage = EMPTY_USAGE;
    let lastError: Error | undefined;
    for (let attempt = 0; attempt < (structured ? 3 : 1); attempt += 1) {
      const result = await callModel({
        ref: this.ref,
        maxTokens: 8000,
        json: structured,
        messages: [
          {
            role: "system",
            content: structured ? STRUCTURED_INSTRUCTION : PROSE_INSTRUCTION,
          },
          {
            role: "user",
            content: JSON.stringify({ previous, newEvents: events }),
          },
        ],
      });
      usage = addUsage(usage, result.usage);
      if (!structured) return { summary: result.text, usage };
      try {
        const cleaned = result.text
          .trim()
          .replace(/^```(?:json)?/i, "")
          .replace(/```$/, "");
        const memory = JSON.parse(cleaned) as StructuredMemory;
        if (!Array.isArray(memory.items)) throw new Error("no items array");
        return { memory, usage };
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
      }
    }
    throw lastError ?? new Error("Structured compaction failed");
  }
}
