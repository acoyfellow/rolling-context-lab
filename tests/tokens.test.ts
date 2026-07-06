import { describe, expect, test } from "bun:test";
import { makeBudget, takeTailWithin } from "../src/tokens";

const events = [
  { id: "one", role: "user" as const, content: "a".repeat(40) },
  { id: "two", role: "assistant" as const, content: "b".repeat(40) },
  { id: "three", role: "tool" as const, content: "c".repeat(40) },
];

describe("budgets", () => {
  test("converts percentages to active and tail budgets", () => {
    expect(makeBudget(1_000_000, 5, 20)).toEqual({
      modelWindowTokens: 1_000_000,
      activePercent: 5,
      activeTokens: 50_000,
      recentTailTokens: 10_000,
    });
  });

  test("keeps the newest complete events that fit", () => {
    expect(takeTailWithin(events, 20).map((event) => event.id)).toEqual([
      "three",
    ]);
  });
});
