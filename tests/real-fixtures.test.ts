import { expect, test } from "bun:test";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import {
  aliasFixtureTargets,
  assertRealProbeValidity,
  deriveRealProbes,
  normalizeOperationHistoryAnswer,
  parseJudgeJson,
  scoreRealRecovery,
  toAgentEvents,
  validateRealProbeValidity,
  type RealFixture,
} from "../src/real-bridge";
import { makeBudget, takeTailWithin } from "../src/tokens";

// Committed guard for sanitized real-trajectory fixtures (receipt-15/16/17).
// The LLM de-anon reviewer is unreliable; THIS deterministic scan is the gate.

const DIR = "fixtures/real";

// Leak patterns that must never survive in a published fixture. Mirrors
// tools/leak-scan.ts; duplicated here so CI fails without the tool.
const LEAK_PATTERNS: Array<{ name: string; re: RegExp; allow?: RegExp }> = [
  { name: "jwt", re: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./ },
  { name: "openai-key", re: /sk-[A-Za-z0-9_-]{20,}/ },
  { name: "gh-token", re: /gh[pousr]_[A-Za-z0-9]{20,}/ },
  {
    name: "email",
    re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/,
    allow:
      /<EMAIL>|@<ORG>|@earendil|@contributron|@loops|@mote|@cloudflare\.example/,
  },
  { name: "home-abs", re: /\/Users\/[A-Za-z0-9._-]+|\/home\/[A-Za-z0-9._-]+/ },
  { name: "tilde-home", re: /~\/[A-Za-z0-9._-]+/, allow: /~\/<REPO>/ },
  {
    name: "cf-internal",
    re: /[a-z0-9.-]+\.(?:cfdata\.org|cloudflareaccess\.com)/i,
  },
  { name: "org-domain", re: /[a-z0-9.-]+\.cloudflare\.(?:dev|com|net)/i },
  { name: "org-token", re: /\bcloudflared?\b/i },
  { name: "username", re: /\bjcoeyman\b/i },
  { name: "given-name", re: /\bjordan\b/i },
  { name: "personal-domain", re: /\bcoey\.dev\b/i },
  { name: "gh-handle", re: /\bacoyfellow\b/i },
  {
    name: "mac-tmp",
    re: /\/(?:private\/)?var\/folders\/[A-Za-z0-9._/+-]+/,
    allow: /<TMP>/,
  },
];

const fixtures = existsSync(DIR)
  ? readdirSync(DIR).filter((f) => f.endsWith(".json"))
  : [];

test("real fixtures exist", () => {
  expect(fixtures.length).toBeGreaterThanOrEqual(2);
});

test("judge JSON parsing accepts fenced or prose-prefixed objects", () => {
  expect(parseJudgeJson('{"ops":{"p":"edit"}}')).toEqual({
    ops: { p: "edit" },
  });
  expect(
    parseJudgeJson(
      'Let me reconstruct it.\n```json\n{"ops":{"p":"write>edit"}}\n```',
    ),
  ).toEqual({ ops: { p: "write>edit" } });
  expect(() => parseJudgeJson("There is no object here.")).toThrow(
    "contains no valid JSON object",
  );
});

test("judge normalization scores unknown answers instead of retrying them", () => {
  expect(
    normalizeOperationHistoryAnswer({ probe: " UNKNOWN " }, ["probe"]),
  ).toEqual({ probe: "UNKNOWN" });
  expect(() =>
    normalizeOperationHistoryAnswer({ wrong: "edit" }, ["probe"]),
  ).toThrow("missing or extra probe IDs");
  expect(() =>
    normalizeOperationHistoryAnswer({ probe: 3 }, ["probe"]),
  ).toThrow("is not a string");
});

test("recovery scoring requires the matching candidate target", () => {
  const probe = {
    id: "src/example.ts#touch-3",
    path: "src/example.ts",
    operationSignature: "write>edit>edit",
    candidatePaths: ["src/example.ts", "src/other.ts"],
    touchCount: 3,
    firstIndex: 1,
    lastIndex: 3,
    operationIndices: [1, 2, 3],
  };
  expect(
    scoreRealRecovery([probe], { [probe.id]: "src/example.ts" }).recovered,
  ).toBe(1);
  expect(
    scoreRealRecovery([probe], { [probe.id]: "src/other.ts" }).recovered,
  ).toBe(0);
  expect(scoreRealRecovery([probe], { [probe.id]: "unknown" }).recovered).toBe(
    0,
  );
});

for (const file of fixtures) {
  const text = readFileSync(`${DIR}/${file}`, "utf8");

  test(`${file} has no leaks`, () => {
    for (const rule of LEAK_PATTERNS) {
      const matches = text.match(new RegExp(rule.re, "g")) ?? [];
      const real = matches.filter((m) => !(rule.allow && rule.allow.test(m)));
      expect({ rule: rule.name, hits: real }).toEqual({
        rule: rule.name,
        hits: [],
      });
    }
  });

  test(`${file} has reduced provenance only`, () => {
    const fx = JSON.parse(text) as RealFixture;
    expect(Object.keys(fx.provenance).sort()).toEqual([
      "date",
      "sessionSha",
      "source",
    ]);
    // sessionSha is a short fixture identifier, never a path.
    expect(fx.provenance.sessionSha).toMatch(/^[a-f0-9]{16}$/);
    expect(fx.provenance.source).not.toContain("/");
    if (fx.id === "real-planning-research-v2") {
      expect(fx.provenance.date).toBe("redacted");
      for (const event of fx.events) {
        expect(event.content.length % 200).toBe(0);
        expect(event.content).toMatch(
          /^\[(?:user text|assistant text|action: [^\]]+|tool output)\] [x ]+$/,
        );
        if (event.target) expect(event.target).toMatch(/^<TARGET-\d+>$/);
      }
    }
  });

  test(`${file} reports independent high-entropy probe validity`, () => {
    const source = JSON.parse(text) as RealFixture;
    const fx = aliasFixtureTargets(source);
    const serialized = JSON.stringify(fx);
    for (const event of fx.events) {
      if (event.target) expect(event.target).toMatch(/^<TARGET-\d+>$/);
    }
    for (const target of source.events
      .map((event) => event.target)
      .filter((value): value is string => Boolean(value))) {
      if (!/^<TARGET-\d+>$/.test(target))
        expect(serialized).not.toContain(target);
    }
    const tail = takeTailWithin(
      toAgentEvents(fx),
      makeBudget(8000, 25, 25).activeTokens,
    );
    const probes = deriveRealProbes(fx, fx.events.length - tail.length);
    const validity = validateRealProbeValidity(
      fx,
      probes,
      new Set(tail.map((event) => event.id)),
    );
    const probedPaths = new Set(probes.map((probe) => probe.path));
    for (const probe of probes) {
      expect(probe.id).toMatch(/^probe-\d{3}$/);
      expect(probe.id).not.toContain(probe.path);
      expect(probe.candidatePaths).toHaveLength(4);
      expect(probe.candidatePaths).toContain(probe.path);
      for (const decoy of probe.candidatePaths.filter(
        (candidate) => candidate !== probe.path,
      )) {
        expect(probedPaths.has(decoy)).toBe(false);
      }
    }
    expect(() => assertRealProbeValidity(validity)).not.toThrow();
    expect(validity.independentTargets).toBeGreaterThanOrEqual(4);
    expect(validity.fullContextRecovery).toBe(1);
    expect(validity.recencyVisibleRecovery).toBeLessThanOrEqual(0.4);
    expect(validity.repeatedTouch).toBe(true);
    expect(validity.outsideRecencyTail).toBe(true);
    expect(validity.labelDiversity.dominantShare).toBeLessThanOrEqual(0.4);
  });
}

test("real-bridge v2 selects only valid fixtures", () => {
  const selected = ["real-coding-debug", "real-planning-research-v2"];
  const selectedFixtures = fixtures
    .map(
      (file) =>
        JSON.parse(readFileSync(`${DIR}/${file}`, "utf8")) as RealFixture,
    )
    .filter((fixture) => selected.includes(fixture.id));
  expect(selectedFixtures).toHaveLength(selected.length);
  for (const source of selectedFixtures) {
    const fx = aliasFixtureTargets(source);
    const tail = takeTailWithin(
      toAgentEvents(fx),
      makeBudget(8000, 25, 25).activeTokens,
    );
    const probes = deriveRealProbes(fx, fx.events.length - tail.length);
    expect(() =>
      assertRealProbeValidity(
        validateRealProbeValidity(
          fx,
          probes,
          new Set(tail.map((event) => event.id)),
        ),
      ),
    ).not.toThrow();
  }
});
