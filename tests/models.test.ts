import { afterEach, expect, spyOn, test } from "bun:test";
import { callModel, parseModelRef } from "../src/providers/models";

const originalFetch = globalThis.fetch;
const originalHeader = process.env.RCL_API_KEY_HEADER;
const originalPrefix = process.env.RCL_API_KEY_PREFIX;
const originalExtras = process.env.RCL_EXTRA_HEADERS_JSON;

const responses = {
  openai: {
    model: "served-openai",
    choices: [{ message: { content: "openai answer" } }],
    usage: { prompt_tokens: 10, completion_tokens: 2 },
  },
  anthropic: {
    model: "served-anthropic",
    content: [{ type: "text", text: "anthropic answer" }],
    usage: { input_tokens: 11, output_tokens: 3 },
  },
  google: {
    modelVersion: "served-google",
    candidates: [{ content: { parts: [{ text: "google answer" }] } }],
    usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 4 },
  },
};

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const [name, value] of [
    ["RCL_API_KEY_HEADER", originalHeader],
    ["RCL_API_KEY_PREFIX", originalPrefix],
    ["RCL_EXTRA_HEADERS_JSON", originalExtras],
  ] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

test.each([
  {
    family: "openai" as const,
    expectedUrl: "https://api.openai.com/v1/chat/completions",
    authHeader: "authorization",
    authValue: "Bearer test-key",
  },
  {
    family: "anthropic" as const,
    expectedUrl: "https://api.anthropic.com/v1/messages",
    authHeader: "x-api-key",
    authValue: "test-key",
  },
  {
    family: "google" as const,
    expectedUrl:
      "https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent",
    authHeader: "x-goog-api-key",
    authValue: "test-key",
  },
])(
  "$family uses its public API shape and provider-specific authentication",
  async ({ family, expectedUrl, authHeader, authValue }) => {
    let requestUrl = "";
    let requestHeaders = new Headers();
    spyOn(globalThis, "fetch").mockImplementation((async (
      input: string | URL | Request,
      init?: RequestInit,
    ) => {
      requestUrl = String(input);
      requestHeaders = new Headers(init?.headers);
      return new Response(JSON.stringify(responses[family]), { status: 200 });
    }) as typeof fetch);

    const result = await callModel({
      ref: { family, model: "test-model" },
      messages: [{ role: "user", content: "test" }],
      maxTokens: 20,
      token: "test-key",
    });

    expect(requestUrl).toBe(expectedUrl);
    expect(requestHeaders.get(authHeader)).toBe(authValue);
    expect(result.servedModel).toBe(`served-${family}`);
    expect(result.usage.calls).toBe(1);
  },
);

test("explicit transport headers are configurable without storing endpoint details", async () => {
  let requestHeaders = new Headers();
  process.env.RCL_API_KEY_HEADER = "x-custom-key";
  process.env.RCL_API_KEY_PREFIX = "Token ";
  process.env.RCL_EXTRA_HEADERS_JSON = JSON.stringify({ "x-client": "lab" });
  spyOn(globalThis, "fetch").mockImplementation((async (
    _input: string | URL | Request,
    init?: RequestInit,
  ) => {
    requestHeaders = new Headers(init?.headers);
    return new Response(JSON.stringify(responses.openai), { status: 200 });
  }) as typeof fetch);

  await callModel({
    ref: { family: "openai", model: "test-model" },
    messages: [{ role: "user", content: "test" }],
    maxTokens: 20,
    token: "test-key",
  });

  expect(requestHeaders.get("x-custom-key")).toBe("Token test-key");
  expect(requestHeaders.get("x-client")).toBe("lab");
  expect(requestHeaders.has("authorization")).toBe(false);
});

test("parseModelRef rejects missing and unknown families", () => {
  expect(() => parseModelRef("no-separator")).toThrow('must be "family:model"');
  expect(() => parseModelRef("unknown:model")).toThrow("Unknown family");
});
