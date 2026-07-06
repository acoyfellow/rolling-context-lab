import type { CompactionUsage } from "../types";

export interface ModelMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface GitHubModelsResponse {
  model?: string;
  choices?: Array<{ message?: { content?: string } }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  };
  error?: { message?: string };
}

export interface ModelCallResult {
  text: string;
  servedModel: string;
  usage: CompactionUsage;
}

let nextRequestAt = 0;

async function throttle(): Promise<void> {
  const waitMs = Math.max(0, nextRequestAt - Date.now());
  if (waitMs > 0) await Bun.sleep(waitMs);
  nextRequestAt = Date.now() + 1_000;
}

export async function callGitHubModel(input: {
  token: string;
  model: string;
  messages: ModelMessage[];
  maxTokens: number;
  temperature: number;
  json?: boolean;
}): Promise<ModelCallResult> {
  let lastError: Error | undefined;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    await throttle();
    let response: Response;
    try {
      response = await fetch(
        "https://models.github.ai/inference/chat/completions",
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${input.token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model: input.model,
            messages: input.messages,
            max_tokens: input.maxTokens,
            temperature: input.temperature,
            ...(input.json ? { response_format: { type: "json_object" } } : {}),
          }),
          signal: AbortSignal.timeout(120_000),
        },
      );
    } catch (error) {
      lastError = new Error(`GitHub Models network request failed`, {
        cause: error,
      });
      await Bun.sleep(250 * 2 ** attempt);
      continue;
    }

    const rawBody = await response.text();
    if (response.status === 429) {
      lastError = new Error(
        `GitHub Models rate limited the request: ${rawBody.slice(0, 300)}`,
      );
      const retryAfter = Number(response.headers.get("retry-after") ?? 0);
      if (retryAfter > 300) {
        throw new Error(
          `GitHub Models quota exhausted; retry-after is ${retryAfter} seconds`,
          { cause: lastError },
        );
      }
      await Bun.sleep(Math.max(60_000, retryAfter * 1_000));
      continue;
    }

    let body: GitHubModelsResponse;
    try {
      body = JSON.parse(rawBody) as GitHubModelsResponse;
    } catch (error) {
      lastError = new Error(
        `GitHub Models returned non-JSON HTTP ${response.status}: ${rawBody.slice(0, 300)}`,
        { cause: error },
      );
      await Bun.sleep(250 * 2 ** attempt);
      continue;
    }
    if (response.ok) {
      const text = body.choices?.[0]?.message?.content;
      if (!text) {
        lastError = new Error("GitHub Models returned no message content");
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
          models: [body.model ?? input.model],
        },
      };
    }

    lastError = new Error(
      `GitHub Models failed (${response.status}): ${body.error?.message ?? "unknown error"}`,
    );
    if (response.status !== 429 && response.status < 500) throw lastError;
    await Bun.sleep(250 * 2 ** attempt);
  }

  throw lastError ?? new Error("GitHub Models request failed");
}
