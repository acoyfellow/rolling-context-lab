import { afterEach, expect, spyOn, test } from "bun:test";
import { GitHubModelsCompactor } from "../src/compactors/github-models";
import { callGitHubModel } from "../src/providers/github-models";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test("GitHub Models compactor never sends fixture annotations", async () => {
  let requestBody = "";
  spyOn(globalThis, "fetch").mockImplementation((async (
    _input: string | URL | Request,
    init?: RequestInit,
  ) => {
    requestBody = String(init?.body ?? "");
    return new Response(
      JSON.stringify({
        model: "gpt-4.1-mini-2025-04-14",
        choices: [{ message: { content: "summary" } }],
        usage: { prompt_tokens: 10, completion_tokens: 2 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch);

  const compactor = new GitHubModelsCompactor("test-token", "test-model");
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

  expect(requestBody).toContain("Visible content");
  expect(requestBody).not.toContain("secret-oracle-label");
  expect(requestBody).not.toContain("Hidden annotation");
  expect(result.usage.models).toEqual(["gpt-4.1-mini-2025-04-14"]);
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
    callGitHubModel({
      token: "test-token",
      model: "test-model",
      messages: [{ role: "user", content: "test" }],
      maxTokens: 8,
      temperature: 0,
    }),
  ).rejects.toThrow("quota exhausted; retry-after is 82945 seconds");
});
