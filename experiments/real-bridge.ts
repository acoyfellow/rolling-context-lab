// Resumable real-trajectory bridge experiment (gate 2, fatal #4).
//
// Each cell runs one context strategy over one sanitized real trajectory, then
// asks an independent judge to recover mechanically derived final file ops.
// Cells checkpoint atomically as they finish, so an interrupted run resumes
// without paying for completed model calls again.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { MultiFamilyCompactorPublic } from "../src/matrix-compactor";
import { callModel, parseModelRef } from "../src/providers/models";
import {
  addUsage,
  EMPTY_USAGE,
  StrategyExecutionError,
} from "../src/strategies/helpers";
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
  type RealProbe,
} from "../src/real-bridge";
import { FreshContextStrategy } from "../src/strategies/fresh";
import { FullContextStrategy } from "../src/strategies/full";
import { RecencyBaselineStrategy } from "../src/strategies/recency-baseline";
import { ThresholdSummaryStrategy } from "../src/strategies/threshold";
import { makeBudget, takeTailWithin } from "../src/tokens";
import type {
  CompactionUsage,
  ContextStrategy,
  StrategyState,
} from "../src/types";

const JUDGE_PROMPT_VERSION = "real-operation-history-target-v3";
const JUDGE_SYSTEM_PROMPT =
  "Reconstruct coding-session action history from possibly compacted context. For each requested operation history, choose the one matching target from its candidate list. Use only the supplied context. Return one JSON object and no prose.";

const STRATEGIES: Record<string, () => ContextStrategy> = {
  "recency-baseline": () => new RecencyBaselineStrategy(),
  "threshold-summary": () => new ThresholdSummaryStrategy(),
  "fresh-context": () => new FreshContextStrategy(),
  "full-context": () => new FullContextStrategy(),
};

interface Config {
  compactor: string;
  judge: string;
  windowTokens: number;
  activePercent: number;
  recentTailPercent: number;
  trials: number;
  concurrency: number;
  maxEvents: number;
  fixturePaths: string[];
  strategies: string[];
  output: string;
}

interface CellSpec {
  fixtureId: string;
  fixturePath: string;
  strategy: string;
  trial: number;
}

interface CellResult extends CellSpec {
  cellId: string;
  fixtureFamily: string;
  fixtureSha256: string;
  events: number;
  probes: number;
  recovered: number;
  retention: number;
  detail: Record<string, boolean>;
  answer: Record<string, string>;
  finalContextTokens: number;
  compactorUsage: CompactionUsage;
  judgeUsage: CompactionUsage;
  compactorServed: string[];
  judgeServed: string;
  durationMs: number;
  completedAt: string;
  error?: string;
  failureKind?: "strategy" | "infra" | "evaluation" | "fixture";
}

interface Artifact {
  schemaVersion: 1;
  runId: string;
  status: "partial" | "complete" | "complete-with-strategy-failures";
  createdAt: string;
  updatedAt: string;
  configHash: string;
  codeRevision: string;
  workingTreeDirty: boolean;
  promptVersion: string;
  promptHash: string;
  expectedCells: number;
  config: Omit<Config, "output" | "concurrency">;
  fixtures: Array<{
    id: string;
    family: string;
    sessionSha: string;
    fixtureSha256: string;
    sourceDate: string;
    source: string;
    eventsUsed: number;
    probes: RealProbe[];
  }>;
  cells: CellResult[];
}

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

function positiveInt(name: string, fallback: number): number {
  const value = Number(arg(name) ?? fallback);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`--${name} must be a positive integer, got ${value}`);
  }
  return value;
}

function requiredModel(name: string, envName: string): string {
  const value = arg(name) ?? process.env[envName];
  if (!value) {
    throw new Error(`Provide --${name} family:model or set ${envName}`);
  }
  parseModelRef(value);
  return value;
}

function loadConfig(): Config {
  const strategies = (arg("strategies") ?? Object.keys(STRATEGIES).join(","))
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  for (const strategy of strategies) {
    if (!STRATEGIES[strategy]) throw new Error(`Unknown strategy: ${strategy}`);
  }

  return {
    compactor: requiredModel("compactor", "RCL_COMPACTOR_MODEL"),
    judge: requiredModel("judge", "RCL_JUDGE_MODEL"),
    windowTokens: positiveInt("window", 8000),
    activePercent: positiveInt("active-percent", 25),
    recentTailPercent: positiveInt("tail-percent", 25),
    trials: positiveInt("trials", 3),
    concurrency: positiveInt("concurrency", 3),
    maxEvents: positiveInt("max-events", 500),
    fixturePaths: (
      arg("fixtures") ??
      "fixtures/real/coding-debug.json,fixtures/real/planning-research-v2.json"
    )
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
    strategies,
    output: arg("output") ?? "results/real-bridge.latest.json",
  };
}

function publicConfig(config: Config): Omit<Config, "output" | "concurrency"> {
  const { output: _output, concurrency: _concurrency, ...rest } = config;
  return rest;
}

function stableHash(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(value))
    .digest("hex")
    .slice(0, 16);
}

function fullHash(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function gitMetadata(): { revision: string; dirty: boolean } {
  try {
    return {
      revision: execFileSync("git", ["rev-parse", "HEAD"], {
        encoding: "utf8",
      }).trim(),
      dirty:
        execFileSync("git", ["status", "--porcelain"], {
          encoding: "utf8",
        }).trim().length > 0,
    };
  } catch {
    return { revision: "unknown", dirty: true };
  }
}

function acquireRunLock(output: string): () => void {
  const lockPath = `${output}.lock`;
  mkdirSync(dirname(lockPath), { recursive: true });
  const claim = (): number => {
    try {
      return openSync(lockPath, "wx", 0o600);
    } catch (error) {
      let active = false;
      try {
        const pid = Number(readFileSync(lockPath, "utf8"));
        if (Number.isInteger(pid) && pid > 0) {
          process.kill(pid, 0);
          active = true;
        }
      } catch {
        // Missing/dead owner: replace the stale lock below.
      }
      if (active) throw new Error(`Another run owns ${lockPath}`);
      try {
        unlinkSync(lockPath);
      } catch {
        throw error;
      }
      return openSync(lockPath, "wx", 0o600);
    }
  };
  const descriptor = claim();
  writeFileSync(descriptor, `${process.pid}\n`);
  closeSync(descriptor);
  return () => {
    try {
      unlinkSync(lockPath);
    } catch {
      // The lock may already have been cleaned after an external termination.
    }
  };
}

function cellId(spec: CellSpec): string {
  return `${spec.fixtureId}:${spec.strategy}:trial-${spec.trial}`;
}

function atomicWrite(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temporary, path);
}

class JudgeExecutionError extends Error {
  constructor(
    message: string,
    readonly usage: CompactionUsage,
  ) {
    super(message);
    this.name = "JudgeExecutionError";
  }
}

function classifyFailure(
  error: unknown,
): "strategy" | "infra" | "evaluation" | "fixture" {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof StrategyExecutionError) return "strategy";
  if (error instanceof JudgeExecutionError) return "evaluation";
  if (/fixture produced no probes|fixture .* invalid/i.test(message)) {
    return "fixture";
  }
  return /exceeds the active budget|returned no summary|no items array|memory .* exceeds/i.test(
    message,
  )
    ? "strategy"
    : "infra";
}

function derivedFileState(
  events: RealFixture["events"],
): RealFixture["derivedFileState"] {
  const final = new Map<string, string>();
  for (const event of events) {
    if (
      event.kind === "toolCall" &&
      (event.tool === "write" || event.tool === "edit") &&
      event.target
    ) {
      final.set(event.target, event.tool);
    }
  }
  return [...final.entries()]
    .map(([path, finalOp]) => ({ path, finalOp }))
    .sort((left, right) => left.path.localeCompare(right.path));
}

function validateFixture(fixture: RealFixture, path: string): void {
  if (fixture.eventCount !== fixture.events.length) {
    throw new Error(`fixture ${path} invalid: eventCount mismatch`);
  }
  const ids = new Set<string>();
  for (const event of fixture.events) {
    if (ids.has(event.id)) {
      throw new Error(
        `fixture ${path} invalid: duplicate event id ${event.id}`,
      );
    }
    ids.add(event.id);
    if (!["user", "assistant", "tool"].includes(event.role)) {
      throw new Error(`fixture ${path} invalid: role ${event.role}`);
    }
    if (!["text", "toolCall", "toolResult"].includes(event.kind)) {
      throw new Error(`fixture ${path} invalid: kind ${event.kind}`);
    }
  }
  const recorded = [...fixture.derivedFileState].sort((left, right) =>
    left.path.localeCompare(right.path),
  );
  if (
    JSON.stringify(recorded) !==
    JSON.stringify(derivedFileState(fixture.events))
  ) {
    throw new Error(`fixture ${path} invalid: derivedFileState mismatch`);
  }
}

function sliceFixture(fixture: RealFixture, maxEvents: number): RealFixture {
  const events = fixture.events.slice(0, maxEvents);
  return {
    ...fixture,
    events,
    eventCount: events.length,
    derivedFileState: derivedFileState(events),
  };
}

async function judge(
  judgeSpec: string,
  context: string,
  probes: RealProbe[],
): Promise<{
  answer: Record<string, string>;
  usage: CompactionUsage;
  servedModel: string;
}> {
  const probeIds = probes.map((probe) => probe.id);
  let lastError: Error | undefined;
  let usage = { ...EMPTY_USAGE };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const result = await callModel({
      ref: parseModelRef(judgeSpec),
      maxTokens: 4000,
      json: true,
      messages: [
        {
          role: "system",
          content: JUDGE_SYSTEM_PROMPT,
        },
        {
          role: "user",
          content: `Context:\n${context}\n\nFor each mechanically derived probe, identify which candidate target has the listed complete operation history:\n${probes.map((probe) => `- ${probe.id}: history=${probe.operationSignature}; candidates=${probe.candidatePaths.join(", ")}`).join("\n")}\nReturn exactly one candidate target per listed probe. Schema: {"ops":{"<probe-id>":"<candidate-target>"}}`,
        },
      ],
    });
    usage = addUsage(usage, result.usage);
    try {
      const parsed = parseJudgeJson(result.text) as {
        ops?: Record<string, unknown>;
      };
      if (!parsed.ops || typeof parsed.ops !== "object") {
        throw new Error("judge response has no ops object");
      }
      const answer = normalizeOperationHistoryAnswer(parsed.ops, probeIds);
      return {
        answer,
        usage,
        servedModel: result.servedModel,
      };
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }
  throw new JudgeExecutionError(
    lastError?.message ?? "judge failed to return valid JSON",
    usage,
  );
}

async function runCell(
  config: Config,
  spec: CellSpec,
  fixture: RealFixture,
  fixtureSha256: string,
  probes: RealProbe[],
): Promise<CellResult> {
  const started = Date.now();
  let state: StrategyState | undefined;
  let finalContextTokens = 0;
  const base = {
    ...spec,
    cellId: cellId(spec),
    fixtureFamily: fixture.family,
    fixtureSha256,
    events: fixture.events.length,
    probes: probes.length,
  };

  try {
    if (probes.length === 0) throw new Error("fixture produced no probes");
    const strategy = STRATEGIES[spec.strategy]!();
    const budget = makeBudget(
      config.windowTokens,
      config.activePercent,
      config.recentTailPercent,
    );
    const compactor = new MultiFamilyCompactorPublic(
      parseModelRef(config.compactor),
    );
    state = strategy.initialize();
    for (const event of toAgentEvents(fixture)) {
      state = await strategy.ingest(state, event, budget, compactor);
    }
    const rendered = strategy.render(state, budget);
    finalContextTokens = rendered.estimatedTokens;
    const context = rendered.messages
      .map((message) => `[${message.role}] ${message.content}`)
      .join("\n");
    const judged = await judge(config.judge, context, probes);
    const score = scoreRealRecovery(probes, judged.answer);
    return {
      ...base,
      recovered: score.recovered,
      retention: score.recovered / score.total,
      detail: score.detail,
      answer: judged.answer,
      finalContextTokens,
      compactorUsage: state.usage,
      judgeUsage: judged.usage,
      compactorServed: state.usage.models ?? [],
      judgeServed: judged.servedModel,
      durationMs: Date.now() - started,
      completedAt: new Date().toISOString(),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const failedUsage =
      error instanceof StrategyExecutionError
        ? error.usage
        : (state?.usage ?? EMPTY_USAGE);
    const failedJudgeUsage =
      error instanceof JudgeExecutionError ? error.usage : EMPTY_USAGE;
    return {
      ...base,
      recovered: 0,
      retention: 0,
      detail: {},
      answer: {},
      finalContextTokens,
      compactorUsage: failedUsage,
      judgeUsage: failedJudgeUsage,
      compactorServed: failedUsage.models ?? [],
      judgeServed: "",
      durationMs: Date.now() - started,
      completedAt: new Date().toISOString(),
      error: message,
      failureKind: classifyFailure(error),
    };
  }
}

async function runBounded<T>(
  jobs: Array<() => Promise<T>>,
  concurrency: number,
  onResult: (value: T) => void,
): Promise<void> {
  let next = 0;
  async function worker(): Promise<void> {
    while (true) {
      const index = next;
      next += 1;
      if (index >= jobs.length) return;
      onResult(await jobs[index]!());
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, jobs.length) }, () => worker()),
  );
}

async function execute(config: Config): Promise<void> {
  const configForArtifact = publicConfig(config);
  const loaded = config.fixturePaths.map((path) => {
    const raw = readFileSync(path);
    const original = JSON.parse(raw.toString("utf8")) as RealFixture;
    validateFixture(original, path);
    const fixture = aliasFixtureTargets(
      sliceFixture(original, config.maxEvents),
    );
    const recencyVisible = takeTailWithin(
      toAgentEvents(fixture),
      makeBudget(
        config.windowTokens,
        config.activePercent,
        config.recentTailPercent,
      ).activeTokens,
    );
    const probes = deriveRealProbes(
      fixture,
      fixture.events.length - recencyVisible.length,
    );
    assertRealProbeValidity(
      validateRealProbeValidity(
        fixture,
        probes,
        new Set(recencyVisible.map((event) => event.id)),
      ),
    );
    return { path, fixture, fixtureSha256: fullHash(raw), probes };
  });
  const fixtureIds = loaded.map(({ fixture }) => fixture.id);
  if (new Set(fixtureIds).size !== fixtureIds.length) {
    throw new Error("fixture configuration invalid: duplicate fixture IDs");
  }
  const promptHash = fullHash(
    `${JUDGE_PROMPT_VERSION}\n${JUDGE_SYSTEM_PROMPT}`,
  );
  const configHash = stableHash({
    config: configForArtifact,
    promptHash,
    fixtures: loaded.map(({ path, fixture, fixtureSha256, probes }) => ({
      path,
      fixtureSha256,
      eventsUsed: fixture.events.length,
      probes,
    })),
  });
  const expectedCells =
    loaded.length * config.strategies.length * config.trials;
  const git = gitMetadata();

  let artifact: Artifact;
  try {
    artifact = JSON.parse(readFileSync(config.output, "utf8")) as Artifact;
    if (artifact.configHash !== configHash) {
      throw new Error(
        `Existing ${config.output} has config ${artifact.configHash}, expected ${configHash}; choose another --output`,
      );
    }
  } catch (error) {
    if (
      error instanceof Error &&
      !error.message.includes("ENOENT") &&
      !error.message.includes("no such file")
    ) {
      throw error;
    }
    const now = new Date().toISOString();
    artifact = {
      schemaVersion: 1,
      runId: `${configHash}-${Date.now()}`,
      status: "partial",
      createdAt: now,
      updatedAt: now,
      configHash,
      codeRevision: git.revision,
      workingTreeDirty: git.dirty,
      promptVersion: JUDGE_PROMPT_VERSION,
      promptHash,
      expectedCells,
      config: configForArtifact,
      fixtures: loaded.map(({ fixture, fixtureSha256, probes }) => ({
        id: fixture.id,
        family: fixture.family,
        sessionSha: fixture.provenance.sessionSha,
        fixtureSha256,
        sourceDate: fixture.provenance.date,
        source: fixture.provenance.source,
        eventsUsed: fixture.events.length,
        probes,
      })),
      cells: [],
    };
    atomicWrite(config.output, artifact);
  }

  const completed = new Set(
    artifact.cells
      .filter(
        (cell) =>
          cell.failureKind !== "infra" && cell.failureKind !== "evaluation",
      )
      .map((cell) => cell.cellId),
  );
  const specs: CellSpec[] = [];
  for (const { path, fixture } of loaded) {
    for (const strategy of config.strategies) {
      for (let trial = 1; trial <= config.trials; trial += 1) {
        const spec = {
          fixtureId: fixture.id,
          fixturePath: path,
          strategy,
          trial,
        };
        if (!completed.has(cellId(spec))) specs.push(spec);
      }
    }
  }

  console.log(
    `real bridge: ${specs.length} pending cells, ${artifact.cells.length} checkpointed, concurrency=${config.concurrency}, config=${configHash}`,
  );
  const byId = new Map(loaded.map((item) => [item.fixture.id, item]));
  await runBounded(
    specs.map((spec) => async () => {
      const item = byId.get(spec.fixtureId);
      if (!item) throw new Error(`Missing fixture ${spec.fixtureId}`);
      return runCell(
        config,
        spec,
        item.fixture,
        item.fixtureSha256,
        item.probes,
      );
    }),
    config.concurrency,
    (result) => {
      artifact.cells = artifact.cells.filter(
        (existing) => existing.cellId !== result.cellId,
      );
      artifact.cells.push(result);
      artifact.cells.sort((a, b) => a.cellId.localeCompare(b.cellId));
      artifact.updatedAt = new Date().toISOString();
      artifact.status = "partial";
      atomicWrite(config.output, artifact);
      const outcome = result.error
        ? `${result.failureKind}: ${result.error.slice(0, 100)}`
        : `${result.recovered}/${result.probes}`;
      console.log(`${result.cellId} -> ${outcome}`);
    },
  );

  const retryable = artifact.cells.filter(
    (cell) => cell.failureKind === "infra" || cell.failureKind === "evaluation",
  ).length;
  const strategyFailures = artifact.cells.filter(
    (cell) => cell.failureKind === "strategy",
  ).length;
  artifact.status =
    retryable > 0 || artifact.cells.length !== expectedCells
      ? "partial"
      : strategyFailures > 0
        ? "complete-with-strategy-failures"
        : "complete";
  artifact.updatedAt = new Date().toISOString();
  atomicWrite(config.output, artifact);
  console.log(
    `${artifact.status}: ${artifact.cells.length}/${expectedCells} cells, ${strategyFailures} strategy failures, ${retryable} retryable infra/evaluation failures -> ${config.output}`,
  );
}

async function main(): Promise<void> {
  const config = loadConfig();
  const releaseLock = acquireRunLock(config.output);
  try {
    await execute(config);
  } finally {
    releaseLock();
  }
}

await main();
