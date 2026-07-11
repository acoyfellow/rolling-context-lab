import type { CompactionUsage } from "../types";

export interface ModelMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface GatewayResponse {
  model?: string;
  choices?: Array<{ message?: { content?: string } }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_tokens_details?: {
      cached_tokens?: number;
      cache_write_tokens?: number;
    };
  };
  error?: { message?: string };
}

export interface ModelCallResult {
  text: string;
  servedModel: string;
  usage: CompactionUsage;
}

export function resolveGatewayToken(): string {
  const token = process.env.OPENAI_COMPATIBLE_API_KEY;
  if (token) return token;

  throw new Error(
    "No gateway API key. Set OPENAI_COMPATIBLE_API_KEY before running a live sweep.",
  );
}

function baseUrl(): string {
  const url = process.env.OPENAI_COMPATIBLE_BASE_URL;
  if (!url) {
    throw new Error(
      "No gateway endpoint. Set OPENAI_COMPATIBLE_BASE_URL to an OpenAI-compatible API base URL.",
    );
  }
  return url.replace(/\/+$/, "");
}

let nextRequestAt = 0;

async function throttle(): Promise<void> {
  const waitMs = Math.max(0, nextRequestAt - Date.now());
  if (waitMs > 0) await Bun.sleep(waitMs);
  nextRequestAt = Date.now() + 500;
}

export async function callGatewayModel(input: {
  token: string;
  model: string;
  messages: ModelMessage[];
  maxTokens: number;
  json?: boolean;
}): Promise<ModelCallResult> {
  const endpoint = baseUrl();
  let lastError: Error | undefined;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    await throttle();
    let response: Response;
    try {
      response = await fetch(`${endpoint}/chat/completions`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${input.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: input.model,
          messages: input.messages,
          // Reasoning models on this gateway reject `max_tokens` and any custom
          // temperature; use `max_completion_tokens` and the default temperature.
          max_completion_tokens: input.maxTokens,
          ...(input.json ? { response_format: { type: "json_object" } } : {}),
        }),
        signal: AbortSignal.timeout(180_000),
      });
    } catch (error) {
      lastError = new Error("Gateway network request failed", {
        cause: error,
      });
      await Bun.sleep(250 * 2 ** attempt);
      continue;
    }

    const rawBody = await response.text();
    if (response.status === 429) {
      lastError = new Error(
        `Gateway rate limited the request: ${rawBody.slice(0, 300)}`,
      );
      const retryAfter = Number(response.headers.get("retry-after") ?? 0);
      if (retryAfter > 300) {
        throw new Error(
          `Gateway quota exhausted; retry-after is ${retryAfter} seconds`,
          { cause: lastError },
        );
      }
      await Bun.sleep(Math.max(30_000, retryAfter * 1_000));
      continue;
    }

    let body: GatewayResponse;
    try {
      body = JSON.parse(rawBody) as GatewayResponse;
    } catch (error) {
      lastError = new Error(
        `Gateway returned non-JSON HTTP ${response.status}: ${rawBody.slice(0, 300)}`,
        { cause: error },
      );
      await Bun.sleep(250 * 2 ** attempt);
      continue;
    }
    if (response.ok) {
      const text = body.choices?.[0]?.message?.content;
      if (!text) {
        lastError = new Error("Gateway returned no message content");
        await Bun.sleep(250 * 2 ** attempt);
        continue;
      }
      return {
        text,
        servedModel: body.model ?? input.model,
        usage: {
          calls: 1,
          inputTokens: body.usage?.prompt_tokens ?? 0,
          outputTokens: body.usage?.completion_tokens ?? 0,
          cacheReadTokens:
            body.usage?.prompt_tokens_details?.cached_tokens ?? 0,
          cacheWriteTokens:
            body.usage?.prompt_tokens_details?.cache_write_tokens ?? 0,
          models: [body.model ?? input.model],
        },
      };
    }

    lastError = new Error(
      `Gateway failed (${response.status}): ${body.error?.message ?? "unknown error"}`,
    );
    if (response.status !== 429 && response.status < 500) throw lastError;
    await Bun.sleep(250 * 2 ** attempt);
  }

  throw lastError ?? new Error("Gateway request failed");
}
