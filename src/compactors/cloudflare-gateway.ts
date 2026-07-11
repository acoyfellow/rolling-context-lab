import { callGatewayModel } from "../providers/cloudflare-gateway";
import { addUsage, EMPTY_USAGE } from "../strategies/helpers";
import type {
  CompactionRequest,
  CompactionResult,
  Compactor,
  StructuredMemory,
} from "../types";

const STRUCTURED_INSTRUCTION = `Update a bounded working memory from the previous memory and new events.
Return one JSON object with exactly this shape:
{"items":[{"id":"stable-id","kind":"goal|file|constraint|decision|correction|failure|unresolved|completion","statement":"concise factual statement","sourceEventIds":["event-id"],"status":"active|superseded","supersedes":"optional-id"}]}
Preserve corrections, failed attempts, negative constraints, decision reasons, unresolved questions, and provenance. When a new item supersedes an old one, retain the old item as superseded and the new one as active. Never invent a source event or fact. Include all still-relevant prior items, not only new items.`;

const PROSE_INSTRUCTION = `Update a compact continuation summary from the previous summary and new events. Preserve goals, active file paths, corrections, failed approaches that must not be retried, negative constraints, decisions with reasons, unresolved questions, and source event IDs. Clearly mark replaced decisions as superseded. Never invent facts. Return only the summary.`;

function parseMemory(text: string): StructuredMemory {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let value: StructuredMemory;
  try {
    value = JSON.parse(cleaned) as StructuredMemory;
  } catch (error) {
    throw new Error(
      `Cloudflare gateway returned invalid structured memory JSON: ${cleaned.slice(0, 500)}`,
      { cause: error },
    );
  }
  if (!Array.isArray(value.items)) {
    throw new Error(
      "Cloudflare gateway structured compactor returned no items array",
    );
  }
  return value;
}

export class CloudflareGatewayCompactor implements Compactor {
  readonly name = "cloudflare-gateway";

  constructor(
    private readonly token: string,
    private readonly model: string,
  ) {}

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
      const result = await callGatewayModel({
        token: this.token,
        model: this.model,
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
        // Reasoning models spend part of the budget on hidden reasoning tokens,
        // so the visible-output budget must be generous.
        maxTokens: 8000,
        json: structured,
      });
      usage = addUsage(usage, result.usage);

      if (!structured) return { summary: result.text, usage };
      try {
        return { memory: parseMemory(result.text), usage };
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
      }
    }

    throw lastError ?? new Error("Structured compaction failed");
  }
}
