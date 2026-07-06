import type { ExperimentResult, RunResult } from "./types";

function mean(values: number[]): string {
  return (
    values.reduce((sum, value) => sum + value, 0) / values.length
  ).toFixed(2);
}

function aggregateRows(runs: RunResult[]): string[] {
  const groups = new Map<string, RunResult[]>();
  for (const run of runs) {
    const key = `${run.strategy}:${run.activePercent}`;
    groups.set(key, [...(groups.get(key) ?? []), run]);
  }

  return [...groups.values()].map((group) => {
    const first = group[0]!;
    const behavior = group
      .map((run) => run.behavioralReplay?.checksPassed)
      .filter((value): value is number => value !== undefined);
    return `| ${first.strategy} | ${first.activePercent}% | ${group.length} | ${mean(group.map((run) => run.probesPassed))}/${first.probesTotal} | ${behavior.length > 0 ? `${mean(behavior)}/${first.behavioralReplay?.checksTotal}` : "n/a"} | ${group.reduce((sum, run) => sum + run.compactionUsage.calls, 0)} | ${group.reduce((sum, run) => sum + run.compactionUsage.inputTokens, 0)} | ${group.reduce((sum, run) => sum + run.compactionUsage.outputTokens, 0)} | ${group.reduce((sum, run) => sum + (run.behavioralReplay?.usage.inputTokens ?? 0), 0)} | ${group.reduce((sum, run) => sum + (run.behavioralReplay?.usage.outputTokens ?? 0), 0)} |`;
  });
}

export function markdownReport(result: ExperimentResult): string {
  const lines = [
    `# ${result.config.name}`,
    "",
    `Generated: ${result.generatedAt}`,
    "",
    `> ${result.disclosure}`,
    "",
    "## Aggregate",
    "",
    "Means are descriptive across the recorded trials; no significance test is implied.",
    "",
    "| Strategy | Cap | Trials | Mean retention | Mean behavior | Compactor calls | Compactor input | Compactor output | Replay input | Replay output |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...aggregateRows(result.runs),
    "",
    "## Trials",
    "",
    "| Strategy | Cap | Trial | Peak est. tokens | Raw exposed | Evicted | Compactor calls | Retention | Behavior | Unsupported memory |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  ];

  for (const run of result.runs) {
    lines.push(
      `| ${run.strategy} | ${run.activePercent}% | ${run.trial} | ${run.peakContextTokens} | ${run.exposedRawEvents} | ${run.evictedEvents} | ${run.compactionUsage.calls} | ${run.probesPassed}/${run.probesTotal} | ${run.behavioralReplay ? `${run.behavioralReplay.checksPassed}/${run.behavioralReplay.checksTotal}` : "n/a"} | ${run.memoryIntegrity?.unsupportedMemoryItems.length ?? "n/a"} |`,
    );
  }

  lines.push(
    "",
    "Active-context counts are provider-neutral estimates (UTF-8 bytes / 4). Live compactor and replay usage fields come from the provider response; offline fixture usage is estimated.",
    "",
  );
  return lines.join("\n");
}
