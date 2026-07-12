import { expect, test } from "bun:test";
import {
  generateTrajectory,
  deriveTruthFromAnnotations,
  stripAnnotations,
} from "../src/trajectory-gen";
import { generateAdversarial } from "../src/trajectory-adversarial";
import type { AgentEvent } from "../src/types";

const genOpts = {
  keys: ["database", "auth", "cache"],
  valuePool: {
    database: ["postgres", "sqlite"],
    auth: ["jwt", "sessions"],
    cache: ["redis", "in-memory"],
  },
  supersessionsPerKey: 3,
  noisePerDecision: 2,
  noiseWords: 30,
  seed: 42,
};

test("generator is deterministic from seed", () => {
  const a = generateTrajectory(genOpts);
  const b = generateTrajectory(genOpts);
  expect(a.events.map((e) => e.id)).toEqual(b.events.map((e) => e.id));
  expect(a.events.map((e) => e.content)).toEqual(
    b.events.map((e) => e.content),
  );
});

test("visible text never contains a literal `set key=value` (no keyword gaming)", () => {
  const { events } = generateTrajectory(genOpts);
  const visible = stripAnnotations(events);
  for (const e of visible) {
    expect(/\bset\s+\w+\s*=/.test(e.content)).toBe(false);
  }
});

test("stripAnnotations removes all oracle annotations", () => {
  const { events } = generateTrajectory(genOpts);
  const visible = stripAnnotations(events);
  expect(visible.every((e) => e.annotations === undefined)).toBe(true);
});

test("truth is derived from annotations, decided by event order (last wins)", () => {
  const { events } = generateTrajectory(genOpts);
  const truth = deriveTruthFromAnnotations(events);
  // recompute expected by scanning annotations in order
  const expected = new Map<string, string>();
  const RE = /^set\s+([a-zA-Z0-9_.-]+)\s*=\s*(.+?)\s*$/;
  for (const e of events) {
    for (const a of e.annotations ?? []) {
      const m = RE.exec(a.statement.trim());
      if (m) expected.set(m[1]!, m[2]!);
    }
  }
  expect([...truth.entries()].sort()).toEqual([...expected.entries()].sort());
});

test("malformed decision annotation throws (no silent contamination)", () => {
  const bad: AgentEvent[] = [
    {
      id: "x",
      role: "user",
      content: "we reset the budget today",
      annotations: [
        { id: "op", kind: "decision", statement: "we reset the budget" },
      ],
    },
  ];
  expect(() => deriveTruthFromAnnotations(bad)).toThrow(/Malformed decision/);
});

test("prose 'reset'/'set' in content does not leak into truth", () => {
  const events: AgentEvent[] = [
    {
      id: "e1",
      role: "user",
      content: "we reset the budget and set expectations high",
      annotations: [
        { id: "op1", kind: "decision", statement: "set database = postgres" },
      ],
    },
  ];
  const truth = deriveTruthFromAnnotations(events);
  expect(truth.get("database")).toBe("postgres");
  expect(truth.size).toBe(1); // 'reset'/'set' in prose did not create keys
});

test("adversarial recency-trap: truth differs from last surface mention", () => {
  const g = generateAdversarial({
    keys: ["database"],
    finalValue: { database: "postgres" },
    decoyValue: { database: "mongodb" },
    decoysPerKey: 4,
    noisePerEvent: 5,
    noiseWords: 20,
    seed: 7,
  });
  expect(g.truth.get("database")).toBe("postgres");
  // the decoy value appears in the visible text (the trap), truth is not it
  const visible = stripAnnotations(g.events)
    .map((e) => e.content)
    .join(" ");
  expect(visible.includes("mongodb")).toBe(true);
});
