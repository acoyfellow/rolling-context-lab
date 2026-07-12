#!/usr/bin/env bun

import { readFileSync, writeFileSync } from "node:fs";

interface Cell {
  strategy: string;
  crossFamily: boolean;
  retention: number;
  compactorCalls: number;
  compactorInputTokens: number;
  compactorOutputTokens: number;
  judgeInputTokens: number;
  judgeOutputTokens: number;
  finalContextTokens: number;
  error?: string;
  failureKind?: "strategy" | "infra";
  _window?: number;
  _cap?: number;
}

const ROOT = "results/expanded";

function load(name: string): Cell[] {
  return JSON.parse(readFileSync(`${ROOT}/${name}`, "utf8")) as Cell[];
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function ci95(values: number[]): [number, number] | undefined {
  if (values.length < 2) return undefined;
  const average = mean(values);
  const variance =
    values.reduce((sum, value) => sum + (value - average) ** 2, 0) /
    (values.length - 1);
  const t95: Record<number, number> = {
    2: 12.706,
    3: 4.303,
    4: 3.182,
    5: 2.776,
  };
  const critical = t95[values.length] ?? 1.96;
  const margin = critical * Math.sqrt(variance / values.length);
  return [Math.max(0, average - margin), Math.min(1, average + margin)];
}

function fixed(value: number): string {
  return value.toFixed(2);
}

function integerMean(cells: Cell[], value: (cell: Cell) => number): string {
  return Math.round(mean(cells.map(value))).toLocaleString("en-US");
}

function summarize(cells: Cell[]): {
  successes: Cell[];
  strategyFailures: number;
  infraFailures: number;
} {
  return {
    successes: cells.filter((cell) => !cell.error),
    strategyFailures: cells.filter((cell) => cell.failureKind === "strategy")
      .length,
    infraFailures: cells.filter((cell) => cell.failureKind === "infra").length,
  };
}

function retention(cells: Cell[]): string {
  const values = cells.map((cell) => cell.retention);
  if (values.length === 0) return "n/a";
  const interval = ci95(values);
  return interval
    ? `${fixed(mean(values))} [${fixed(interval[0])}, ${fixed(interval[1])}]`
    : `${fixed(mean(values))} [n=1]`;
}

const family = load("family-sweep.raw.json");
const pareto = load("pareto.raw.json");
const budgets = load("budget-sweep.raw.json");
const lines: string[] = [
  "# Expanded experiment report",
  "",
  "Generated deterministically by `bun tools/summarize-expanded.ts` from the raw JSON artifacts and `manifest.json` in this directory.",
  "",
  "> Compactor usage is deployment-relevant context-management work. Judge usage is benchmark-only measurement overhead. Recorded trajectories are not regenerated with model calls.",
  "",
  "## Cross-family sign stability",
  "",
  "135 cells: 3 compactor families × 3 judge families × 3 strategies × 5 trials. Synthetic adversarial recency-trap, 6K window, 25% active cap.",
  "",
  "| Strategy | Judge relation | Successful n | Retention mean [95% CI] | Strategy failures | Infra failures |",
  "| --- | --- | ---: | ---: | ---: | ---: |",
];

for (const strategy of [
  "recency-baseline",
  "threshold-summary",
  "fresh-context",
]) {
  for (const cross of [true, false]) {
    const group = family.filter(
      (cell) => cell.strategy === strategy && cell.crossFamily === cross,
    );
    const summary = summarize(group);
    lines.push(
      `| ${strategy} | ${cross ? "cross-family" : "same-family"} | ${summary.successes.length} | ${retention(summary.successes)} | ${summary.strategyFailures} | ${summary.infraFailures} |`,
    );
  }
}

lines.push(
  "",
  "## Retention/cost comparison",
  "",
  "30 cells: 6 strategies × 5 trials. OpenAI compactor, Anthropic judge, 6K window, 25% active cap.",
  "",
  "> Historical failed cells did not preserve partial compactor usage. They are excluded from token/call means and reported as failures; their missing spend makes the displayed failed-strategy cost conservative. The current runner preserves usage on footprint failures.",
  "",
  "| Strategy | Successful n | Retention mean [95% CI] | Mean compactor calls | Mean compactor tokens | Mean judge tokens | Mean final context | Strategy failures | Infra failures |",
  "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
);

for (const strategy of [
  "recency-baseline",
  "threshold-summary",
  "rolling-summary",
  "structured-memory",
  "fresh-context",
  "full-context",
]) {
  const summary = summarize(
    pareto.filter((cell) => cell.strategy === strategy),
  );
  const successful = summary.successes;
  lines.push(
    `| ${strategy} | ${successful.length} | ${retention(successful)} | ${successful.length ? integerMean(successful, (cell) => cell.compactorCalls) : "n/a"} | ${successful.length ? integerMean(successful, (cell) => cell.compactorInputTokens + cell.compactorOutputTokens) : "n/a"} | ${successful.length ? integerMean(successful, (cell) => cell.judgeInputTokens + cell.judgeOutputTokens) : "n/a"} | ${successful.length ? integerMean(successful, (cell) => cell.finalContextTokens) : "n/a"} | ${summary.strategyFailures} | ${summary.infraFailures} |`,
  );
}

lines.push(
  "",
  "## Budget sensitivity",
  "",
  "60 cells: 4 budgets × 5 strategies × 3 trials. OpenAI compactor, Anthropic judge.",
  "",
  "| Active budget | Strategy | Successful n | Retention mean [95% CI] | Mean compactor calls | Mean compactor tokens | Mean final context | Strategy failures | Infra failures |",
  "| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
);

const budgetPairs = [
  [4000, 25],
  [8000, 25],
  [16000, 25],
  [16000, 75],
] as const;
for (const [windowTokens, activePercent] of budgetPairs) {
  for (const strategy of [
    "recency-baseline",
    "threshold-summary",
    "rolling-summary",
    "structured-memory",
    "fresh-context",
  ]) {
    const summary = summarize(
      budgets.filter(
        (cell) =>
          cell._window === windowTokens &&
          cell._cap === activePercent &&
          cell.strategy === strategy,
      ),
    );
    const successful = summary.successes;
    lines.push(
      `| ${Math.round((windowTokens * activePercent) / 100).toLocaleString("en-US")} | ${strategy} | ${successful.length} | ${retention(successful)} | ${successful.length ? integerMean(successful, (cell) => cell.compactorCalls) : "n/a"} | ${successful.length ? integerMean(successful, (cell) => cell.compactorInputTokens + cell.compactorOutputTokens) : "n/a"} | ${successful.length ? integerMean(successful, (cell) => cell.finalContextTokens) : "n/a"} | ${summary.strategyFailures} | ${summary.infraFailures} |`,
    );
  }
}

lines.push(
  "",
  "## Scope",
  "",
  "These three artifacts use one generated adversarial trajectory. They establish cross-family sign stability, budget sensitivity, and cost/failure behavior for that trajectory; they do not establish real-trajectory generalization. The separate resumable real-bridge experiment is the gate for that claim.",
  "",
);

writeFileSync(`${ROOT}/REPORT.md`, lines.join("\n"));
console.log(`wrote ${ROOT}/REPORT.md`);
