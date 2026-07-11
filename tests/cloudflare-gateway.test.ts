import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { CloudflareGatewayCompactor } from "../src/compactors/cloudflare-gateway";
import { callGatewayModel } from "../src/providers/cloudflare-gateway";

const originalFetch = globalThis.fetch;
const originalBaseUrl = process.env.OPENAI_COMPATIBLE_BASE_URL;

beforeEach(() => {
  process.env.OPENAI_COMPATIBLE_BASE_URL = "https://api.example.test/v1";
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalBaseUrl === undefined) {
    delete process.env.OPENAI_COMPATIBLE_BASE_URL;
  } else {
    process.env.OPENAI_COMPATIBLE_BASE_URL = originalBaseUrl;
  }
});

test("gateway compactor never sends fixture annotations", async () => {
  let requestBody = "";
  let requestUrl = "";
  let requestHeaders: Headers | undefined;
  spyOn(globalThis, "fetch").mockImplementation((async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    requestBody = String(init?.body ?? "");
    requestUrl = String(input);
    requestHeaders = new Headers(init?.headers);
    return new Response(
      JSON.stringify({
        model: "gpt-5.6-luna",
        choices: [{ message: { content: "summary" } }],
        usage: {
          prompt_tokens: 10,
          completion_tokens: 2,
          prompt_tokens_details: { cached_tokens: 4, cache_write_tokens: 6 },
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch);

  const compactor = new CloudflareGatewayCompactor(
    "test-token",
    "gpt-5.6-luna",
  );
  const result = await compactor.compact({
    mode: "prose",
    events: [
      {
        id: "event-1",
        role: "user",
        content: "Visible content",
        annotations: [
          {
            id: "secret-oracle-label",
            kind: "goal",
            statement: "Hidden annotation",
          },
        ],
      },
    ],
  });

  expect(requestUrl).toBe("https://api.example.test/v1/chat/completions");
  expect(requestHeaders?.get("authorization")).toBe("Bearer test-token");
  expect(requestBody).toContain("Visible content");
  expect(requestBody).not.toContain("secret-oracle-label");
  expect(requestBody).not.toContain("Hidden annotation");
  expect(result.usage.models).toEqual(["gpt-5.6-luna"]);
  expect(result.usage.cacheReadTokens).toBe(4);
  expect(result.usage.cacheWriteTokens).toBe(6);
});

test("gateway requires an explicit endpoint", async () => {
  delete process.env.OPENAI_COMPATIBLE_BASE_URL;

  await expect(
    callGatewayModel({
      token: "test-token",
      model: "test-model",
      messages: [{ role: "user", content: "test" }],
      maxTokens: 8,
    }),
  ).rejects.toThrow("No gateway endpoint");
});

test("reasoning models use max_completion_tokens and omit temperature", async () => {
  let requestBody = "";
  spyOn(globalThis, "fetch").mockImplementation((async (
    _input: string | URL | Request,
    init?: RequestInit,
  ) => {
    requestBody = String(init?.body ?? "");
    return new Response(
      JSON.stringify({
        model: "gpt-5.6-luna",
        choices: [{ message: { content: "ok" } }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch);

  await callGatewayModel({
    token: "test-token",
    model: "gpt-5.6-luna",
    messages: [{ role: "user", content: "test" }],
    maxTokens: 100,
  });

  const parsed = JSON.parse(requestBody) as Record<string, unknown>;
  expect(parsed.max_completion_tokens).toBe(100);
  expect(parsed).not.toHaveProperty("max_tokens");
  expect(parsed).not.toHaveProperty("temperature");
});

test("day-scale provider quotas fail fast instead of sleeping", async () => {
  spyOn(globalThis, "fetch").mockImplementation(
    (async () =>
      new Response("Too many requests", {
        status: 429,
        headers: { "retry-after": "82945" },
      })) as unknown as typeof fetch,
  );

  await expect(
    callGatewayModel({
      token: "test-token",
      model: "gpt-5.6-luna",
      messages: [{ role: "user", content: "test" }],
      maxTokens: 8,
    }),
  ).rejects.toThrow("quota exhausted; retry-after is 82945 seconds");
});
