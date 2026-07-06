import type {
  CompactionRequest,
  CompactionResult,
  Compactor,
  StructuredMemory,
} from "../types";

interface AnthropicResponse {
  content: Array<{ type: string; text?: string }>;
  usage: { input_tokens: number; output_tokens: number };
}

const STRUCTURED_PROMPT = `Return JSON only with this shape:
{"items":[{"id":"stable-id","kind":"goal|file|constraint|decision|correction|failure|unresolved|completion","statement":"concise factual statement","sourceEventIds":["event-id"],"status":"active|superseded","supersedes":"optional-id"}]}
Preserve corrections, failed attempts, negative constraints, decision reasons, unresolved questions, and provenance. Mark replaced items superseded. Never invent a source.`;

export class AnthropicCompactor implements Compactor {
  readonly name = "anthropic";

  constructor(
    private readonly apiKey: string,
    private readonly model: string,
  ) {}

  async compact(request: CompactionRequest): Promise<CompactionResult> {
    const previous =
      request.mode === "structured"
        ? JSON.stringify(request.previousMemory ?? { items: [] })
        : (request.previousSummary ?? "");
    const events = request.events.map(({ id, role, content }) => ({
      id,
      role,
      content,
    }));
    const instruction =
      request.mode === "structured"
        ? STRUCTURED_PROMPT
        : "Write a compact continuation summary. Preserve goals, corrections, failed approaches, negative constraints, decisions with reasons, unresolved questions, and event IDs. Do not invent facts.";

    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 4096,
        temperature: 0,
        system: instruction,
        messages: [
          {
            role: "user",
            content: JSON.stringify({ previous, newEvents: events }),
          },
        ],
      }),
    });

    if (!response.ok) {
      throw new Error(
        `Anthropic compaction failed (${response.status}): ${await response.text()}`,
      );
    }

    const data = (await response.json()) as AnthropicResponse;
    const text = data.content.find((block) => block.type === "text")?.text;
    if (!text) throw new Error("Anthropic returned no text compaction block");

    const usage = {
      calls: 1,
      inputTokens: data.usage.input_tokens,
      outputTokens: data.usage.output_tokens,
      models: [this.model],
    };

    if (request.mode === "structured") {
      return { memory: JSON.parse(text) as StructuredMemory, usage };
    }
    return { summary: text, usage };
  }
}
