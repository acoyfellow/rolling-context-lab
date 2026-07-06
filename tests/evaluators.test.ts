import { describe, expect, test } from "bun:test";
import { evaluateMemoryIntegrity } from "../src/evaluators/memory-integrity";
import { evaluateTaskOutput } from "../src/evaluators/task-output";
import type { AgentEvent, StructuredMemory } from "../src/types";

const events: AgentEvent[] = [
  {
    id: "e1",
    role: "user",
    content: "Use the first path",
    annotations: [
      { id: "path-1", kind: "file", statement: "Use the first path" },
    ],
  },
  {
    id: "e2",
    role: "user",
    content: "Use the second path",
    annotations: [
      {
        id: "path-2",
        kind: "file",
        statement: "Use the second path",
        supersedes: "path-1",
      },
    ],
  },
];

describe("evaluators", () => {
  test("flags unsupported provenance and stale superseded memory", () => {
    const memory: StructuredMemory = {
      items: [
        {
          id: "path-1",
          kind: "file",
          statement: "Use the first path",
          sourceEventIds: ["e1"],
          status: "active",
        },
        {
          id: "invented",
          kind: "decision",
          statement: "Unsupported claim",
          sourceEventIds: ["missing-event"],
          status: "active",
        },
      ],
    };

    expect(evaluateMemoryIntegrity(memory, events)).toEqual({
      unsupportedMemoryItems: ["invented"],
      supersessionErrors: ["path-1"],
    });
  });

  test("checks deterministic task-output requirements and prohibitions", () => {
    const [result] = evaluateTaskOutput("Use Layer.effect in the active path", [
      {
        id: "layer-choice",
        mustContain: ["Layer.effect"],
        mustNotContain: ["Layer.sync"],
      },
    ]);

    expect(result?.passed).toBe(true);
  });
});
