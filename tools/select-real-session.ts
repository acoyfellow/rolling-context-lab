#!/usr/bin/env bun
// Deterministically select a private, user-owned planning/research session for
// the public reduced-provenance action-history fixture. Raw text and paths are
// never printed or written; only the sanitized selected fixture is emitted.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  assertRealProbeValidity,
  deriveRealProbes,
  toAgentEvents,
  validateRealProbeValidity,
  type RealFixture,
} from "../src/real-bridge";
import { makeBudget, takeTailWithin } from "../src/tokens";
import { buildSanitizedFixture } from "./sanitize-session";

const SELECTION_VERSION = "planning-research-independent-targets-v1";
const MAX_EVENTS = 500;
const WINDOW_TOKENS = 8000;
const ACTIVE_PERCENT = 25;
const TAIL_PERCENT = 25;
const PLANNING_TERMS =
  /\b(plan|planning|research|investigate|investigation|compare|comparison|evaluate|evaluation|strategy|strategic|design|review|analysis|analyze)\b/i;

function textContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (!part || typeof part !== "object") return "";
      const value = part as Record<string, unknown>;
      return value.type === "text" ? String(value.text ?? "") : "";
    })
    .join("\n");
}

function isPlanningResearchSession(path: string): boolean {
  const lines = readFileSync(path, "utf8").split("\n");
  for (const line of lines) {
    try {
      const entry = JSON.parse(line) as {
        type?: string;
        message?: { role?: string; content?: unknown };
      };
      if (entry.type !== "message" || entry.message?.role !== "user") continue;
      return PLANNING_TERMS.test(textContent(entry.message.content));
    } catch {
      // Ignore malformed lines exactly as the fixture extractor does.
    }
  }
  return false;
}

function validityFor(fixture: RealFixture) {
  const tail = takeTailWithin(
    toAgentEvents(fixture),
    makeBudget(WINDOW_TOKENS, ACTIVE_PERCENT, TAIL_PERCENT).activeTokens,
  );
  const probes = deriveRealProbes(fixture, fixture.events.length - tail.length);
  return validateRealProbeValidity(
    fixture,
    probes,
    new Set(tail.map((event) => event.id)),
  );
}

interface Candidate {
  path: string;
  fixture: RealFixture;
  validity: ReturnType<typeof validityFor>;
}

async function main(): Promise<void> {
  const [sessionRoot, outputPath, manifestPath] = Bun.argv.slice(2);
  if (!sessionRoot || !outputPath || !manifestPath) {
    throw new Error(
      "Usage: bun tools/select-real-session.ts <private-session-root> <fixture-output.json> <selection-manifest.json>",
    );
  }

  const glob = new Bun.Glob("**/*.jsonl");
  let scanned = 0;
  let classified = 0;
  const passing: Candidate[] = [];
  for await (const relative of glob.scan({
    cwd: sessionRoot,
    onlyFiles: true,
  })) {
    const path = `${sessionRoot}/${relative}`;
    scanned += 1;
    if (!isPlanningResearchSession(path)) continue;
    classified += 1;
    const fixture = buildSanitizedFixture(
      path,
      "planning-research-v2",
      MAX_EVENTS,
      true,
    ) as RealFixture;
    if (fixture.events.length !== MAX_EVENTS) continue;
    const validity = validityFor(fixture);
    try {
      assertRealProbeValidity(validity);
      passing.push({ path, fixture, validity });
    } catch {
      // An inadequate private candidate contributes only to aggregate counts.
    }
  }

  passing.sort(
    (left, right) =>
      right.validity.independentTargets - left.validity.independentTargets ||
      left.validity.labelDiversity.dominantShare -
        right.validity.labelDiversity.dominantShare ||
      left.fixture.provenance.sessionSha.localeCompare(
        right.fixture.provenance.sessionSha,
      ),
  );
  const selected = passing[0];
  if (!selected) {
    throw new Error(
      `No adequate candidate: scanned=${scanned}, classified=${classified}, passed=0`,
    );
  }

  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(selected.fixture, null, 2)}\n`);
  const manifest = {
    schemaVersion: 1,
    selectionVersion: SELECTION_VERSION,
    classifierTerms: PLANNING_TERMS.source,
    config: {
      maxEvents: MAX_EVENTS,
      windowTokens: WINDOW_TOKENS,
      activePercent: ACTIVE_PERCENT,
      tailPercent: TAIL_PERCENT,
      oneProbePerTarget: true,
    },
    corpus: { scanned, classified, passed: passing.length },
    selected: {
      fixtureId: selected.fixture.id,
      fixtureSha: selected.fixture.provenance.sessionSha,
      validity: selected.validity,
    },
  };
  mkdirSync(dirname(manifestPath), { recursive: true });
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(
    JSON.stringify({
      scanned,
      classified,
      passed: passing.length,
      selected: manifest.selected,
    }),
  );
}

await main();
