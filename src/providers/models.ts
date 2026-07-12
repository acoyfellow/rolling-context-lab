import type { CompactionUsage } from "../types";

// Unified multi-family model access for gate 1 (multi-model, separated
// compactor-vs-judge). Each family uses its public API and an environment-only
// credential. A "family" is a materially different provider lineage.
export type ModelFamily = "openai" | "anthropic" | "google";

export interface ModelMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ModelRef {
  family: ModelFamily;
  model: string;
}

export interface ModelCallResult {
  text: string;
  servedModel: string;
  usage: CompactionUsage;
}

function baseUrl(family: ModelFamily): string {
  const configured =
    family === "openai"
      ? process.env.OPENAI_API_BASE_URL
      : family === "anthropic"
        ? process.env.ANTHROPIC_API_BASE_URL
        : process.env.GOOGLE_API_BASE_URL;
  const fallback =
    family === "openai"
      ? "https://api.openai.com/v1"
      : family === "anthropic"
        ? "https://api.anthropic.com/v1"
        : "https://generativelanguage.googleapis.com/v1beta";
  return (configured ?? fallback).replace(/\/+$/, "");
}

function resolveFamilyToken(family: ModelFamily): string {
  const token =
    family === "openai"
      ? process.env.OPENAI_API_KEY
      : family === "anthropic"
        ? process.env.ANTHROPIC_API_KEY
        : (process.env.GOOGLE_API_KEY ?? process.env.GEMINI_API_KEY);
  if (!token) {
    throw new Error(
      `Missing API key for ${family}; set the provider API key environment variable`,
    );
  }
  return token;
}

function headers(family: ModelFamily, token: string): Record<string, string> {
  const customKeyHeader = process.env.RCL_API_KEY_HEADER;
  const customPrefix = process.env.RCL_API_KEY_PREFIX ?? "";
  let extraHeaders: Record<string, string> = {};
  if (process.env.RCL_EXTRA_HEADERS_JSON) {
    const parsed = JSON.parse(process.env.RCL_EXTRA_HEADERS_JSON) as unknown;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      Object.values(parsed).some((value) => typeof value !== "string")
    ) {
      throw new Error(
        "RCL_EXTRA_HEADERS_JSON must be a JSON object of strings",
      );
    }
    extraHeaders = parsed as Record<string, string>;
  }
  const authentication = customKeyHeader
    ? { [customKeyHeader]: `${customPrefix}${token}` }
    : family === "anthropic"
      ? { "x-api-key": token }
      : family === "google"
        ? { "x-goog-api-key": token }
        : { authorization: `Bearer ${token}` };
  return {
    ...authentication,
    ...(family === "anthropic" ? { "anthropic-version": "2023-06-01" } : {}),
    ...extraHeaders,
    "content-type": "application/json",
  };
}

// Simple per-family throttle so parallel cells do not stampede one provider.
const nextAt: Record<ModelFamily, number> = {
  openai: 0,
  anthropic: 0,
  google: 0,
};
const throttleChain: Record<ModelFamily, Promise<void>> = {
  openai: Promise.resolve(),
  anthropic: Promise.resolve(),
  google: Promise.resolve(),
};
const MIN_GAP_MS: Record<ModelFamily, number> = {
  openai: 400,
  anthropic: 500,
  google: 400,
};

async function throttle(family: ModelFamily): Promise<void> {
  const scheduled = throttleChain[family].then(async () => {
    const wait = Math.max(0, nextAt[family] - Date.now());
    if (wait > 0) await Bun.sleep(wait);
    nextAt[family] = Date.now() + MIN_GAP_MS[family];
  });
  throttleChain[family] = scheduled.catch(() => undefined);
  await scheduled;
}

interface OpenAIBody {
  model?: string;
  choices?: Array<{ message?: { content?: string } }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number };
  };
  error?: { message?: string };
}

interface AnthropicBody {
  model?: string;
  content?: Array<{ type?: string; text?: string }>;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
  };
  error?: { message?: string };
  type?: string;
}

interface GoogleBody {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    cachedContentTokenCount?: number;
  };
  modelVersion?: string;
  error?: { message?: string };
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  label: string,
): Promise<{ status: number; body: string }> {
  let lastError: Error | undefined;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(180_000),
      });
    } catch (error) {
      lastError = new Error(`${label} network error`, { cause: error });
      await Bun.sleep(400 * 2 ** attempt);
      continue;
    }
    const body = await response.text();
    if (response.status === 429) {
      const retryAfter = Number(response.headers.get("retry-after") ?? 0);
      if (retryAfter > 300) {
        throw new Error(`${label} quota exhausted; retry-after ${retryAfter}s`);
      }
      await Bun.sleep(Math.max(20_000, retryAfter * 1_000));
      lastError = new Error(`${label} rate limited`);
      continue;
    }
    // Gateway returns a transient 503 HTML error page intermittently.
    if (response.status === 503 || response.status >= 500) {
      lastError = new Error(
        `${label} ${response.status}: ${body.slice(0, 200)}`,
      );
      await Bun.sleep(500 * 2 ** attempt);
      continue;
    }
    return { status: response.status, body };
  }
  throw lastError ?? new Error(`${label} failed after retries`);
}

async function callOpenAI(
  token: string,
  ref: ModelRef,
  messages: ModelMessage[],
  maxTokens: number,
  json: boolean,
): Promise<ModelCallResult> {
  await throttle("openai");
  const { status, body } = await fetchWithRetry(
    `${baseUrl("openai")}/chat/completions`,
    {
      method: "POST",
      headers: headers("openai", token),
      body: JSON.stringify({
        model: ref.model,
        messages,
        max_completion_tokens: maxTokens,
        ...(json ? { response_format: { type: "json_object" } } : {}),
      }),
    },
    `openai:${ref.model}`,
  );
  const parsed = JSON.parse(body) as OpenAIBody;
  if (status !== 200 || !parsed.choices?.[0]?.message?.content) {
    throw new Error(
      `openai:${ref.model} failed (${status}): ${parsed.error?.message ?? body.slice(0, 200)}`,
    );
  }
  return {
    text: parsed.choices[0].message.content,
    servedModel: parsed.model ?? ref.model,
    usage: {
      calls: 1,
      inputTokens: parsed.usage?.prompt_tokens ?? 0,
      outputTokens: parsed.usage?.completion_tokens ?? 0,
      cacheReadTokens: parsed.usage?.prompt_tokens_details?.cached_tokens ?? 0,
      models: [parsed.model ?? ref.model],
    },
  };
}

async function callAnthropic(
  token: string,
  ref: ModelRef,
  messages: ModelMessage[],
  maxTokens: number,
): Promise<ModelCallResult> {
  await throttle("anthropic");
  // Anthropic separates the system prompt from the message list.
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");
  const turns = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role, content: m.content }));
  const { status, body } = await fetchWithRetry(
    `${baseUrl("anthropic")}/messages`,
    {
      method: "POST",
      headers: headers("anthropic", token),
      body: JSON.stringify({
        model: ref.model,
        max_tokens: maxTokens,
        ...(system ? { system } : {}),
        messages: turns.length > 0 ? turns : [{ role: "user", content: "" }],
      }),
    },
    `anthropic:${ref.model}`,
  );
  const parsed = JSON.parse(body) as AnthropicBody;
  const text = parsed.content
    ?.filter((p) => p.type === "text")
    .map((p) => p.text ?? "")
    .join("");
  if (status !== 200 || !text) {
    throw new Error(
      `anthropic:${ref.model} failed (${status}): ${parsed.error?.message ?? body.slice(0, 200)}`,
    );
  }
  return {
    text,
    servedModel: parsed.model ?? ref.model,
    usage: {
      calls: 1,
      inputTokens: parsed.usage?.input_tokens ?? 0,
      outputTokens: parsed.usage?.output_tokens ?? 0,
      cacheReadTokens: parsed.usage?.cache_read_input_tokens ?? 0,
      cacheWriteTokens: parsed.usage?.cache_creation_input_tokens ?? 0,
      models: [parsed.model ?? ref.model],
    },
  };
}

async function callGoogle(
  token: string,
  ref: ModelRef,
  messages: ModelMessage[],
  maxTokens: number,
  json: boolean,
): Promise<ModelCallResult> {
  await throttle("google");
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");
  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));
  const { status, body } = await fetchWithRetry(
    `${baseUrl("google")}/models/${ref.model}:generateContent`,
    {
      method: "POST",
      headers: headers("google", token),
      body: JSON.stringify({
        contents:
          contents.length > 0
            ? contents
            : [{ role: "user", parts: [{ text: "" }] }],
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        generationConfig: {
          maxOutputTokens: maxTokens,
          ...(json ? { responseMimeType: "application/json" } : {}),
        },
      }),
    },
    `google:${ref.model}`,
  );
  const parsed = JSON.parse(body) as GoogleBody;
  const text = parsed.candidates?.[0]?.content?.parts
    ?.map((p) => p.text ?? "")
    .join("");
  if (status !== 200 || !text) {
    throw new Error(
      `google:${ref.model} failed (${status}): ${parsed.error?.message ?? body.slice(0, 200)}`,
    );
  }
  return {
    text,
    servedModel: parsed.modelVersion ?? ref.model,
    usage: {
      calls: 1,
      inputTokens: parsed.usageMetadata?.promptTokenCount ?? 0,
      outputTokens: parsed.usageMetadata?.candidatesTokenCount ?? 0,
      cacheReadTokens: parsed.usageMetadata?.cachedContentTokenCount ?? 0,
      models: [parsed.modelVersion ?? ref.model],
    },
  };
}

export async function callModel(input: {
  ref: ModelRef;
  messages: ModelMessage[];
  maxTokens: number;
  json?: boolean;
  token?: string;
}): Promise<ModelCallResult> {
  const token = input.token ?? resolveFamilyToken(input.ref.family);
  const json = input.json ?? false;
  switch (input.ref.family) {
    case "openai":
      return callOpenAI(
        token,
        input.ref,
        input.messages,
        input.maxTokens,
        json,
      );
    case "anthropic":
      return callAnthropic(token, input.ref, input.messages, input.maxTokens);
    case "google":
      return callGoogle(
        token,
        input.ref,
        input.messages,
        input.maxTokens,
        json,
      );
    default:
      throw new Error(
        `Unknown model family: ${(input.ref as ModelRef).family}`,
      );
  }
}

export function parseModelRef(spec: string): ModelRef {
  // "family:model", e.g. "anthropic:claude-opus-4-8"
  const idx = spec.indexOf(":");
  if (idx === -1) {
    throw new Error(`Model ref must be "family:model", got "${spec}"`);
  }
  const family = spec.slice(0, idx) as ModelFamily;
  const model = spec.slice(idx + 1);
  if (!["openai", "anthropic", "google"].includes(family)) {
    throw new Error(`Unknown family "${family}" in "${spec}"`);
  }
  return { family, model };
}
