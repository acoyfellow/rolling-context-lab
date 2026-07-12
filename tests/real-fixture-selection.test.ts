import { expect, test } from "bun:test";
import manifest from "../fixtures/real-v2-selection.json";
import fixtureJson from "../fixtures/real/planning-research-v2.json";
import {
  aliasFixtureTargets,
  assertRealProbeValidity,
  deriveRealProbes,
  toAgentEvents,
  validateRealProbeValidity,
  type RealFixture,
} from "../src/real-bridge";
import { makeBudget, takeTailWithin } from "../src/tokens";

const fixture = fixtureJson as RealFixture;

test("the v2 fixture matches the deterministic private-corpus selection manifest", () => {
  expect(manifest.schemaVersion).toBe(1);
  expect(manifest.selectionVersion).toBe(
    "planning-research-independent-targets-v1",
  );
  expect(manifest.config).toEqual({
    maxEvents: 500,
    windowTokens: 8000,
    activePercent: 25,
    tailPercent: 25,
    oneProbePerTarget: true,
  });
  expect(manifest.corpus.scanned).toBeGreaterThan(0);
  expect(manifest.corpus.classified).toBeGreaterThan(0);
  expect(manifest.corpus.passed).toBeGreaterThan(0);
  expect(manifest.selected.fixtureId).toBe(fixture.id);
  expect(manifest.selected.fixtureSha).toBe(fixture.provenance.sessionSha);

  const evaluatedFixture = aliasFixtureTargets(fixture);
  const tail = takeTailWithin(
    toAgentEvents(evaluatedFixture),
    makeBudget(8000, 25, 25).activeTokens,
  );
  const probes = deriveRealProbes(
    evaluatedFixture,
    evaluatedFixture.events.length - tail.length,
  );
  const validity = validateRealProbeValidity(
    evaluatedFixture,
    probes,
    new Set(tail.map((event) => event.id)),
  );
  expect(() => assertRealProbeValidity(validity)).not.toThrow();
  expect(validity).toEqual(manifest.selected.validity);
});
