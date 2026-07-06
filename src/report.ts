import type { ExperimentResult } from "./types";

export function markdownReport(result: ExperimentResult): string {
  const lines = [
    `# ${result.config.name}`,
    "",
    `Generated: ${result.generatedAt}`,
    "",
    `> ${result.disclosure}`,
    "",
    "| Strategy | Active cap | Peak est. tokens | Raw events exposed | Evicted | Compactor calls | Probe retention | Unsupported memory |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  ];

  for (const run of result.runs) {
    lines.push(
      `| ${run.strategy} | ${run.activePercent}% | ${run.peakContextTokens} | ${run.exposedRawEvents} | ${run.evictedEvents} | ${run.compactionUsage.calls} | ${run.probesPassed}/${run.probesTotal} | ${run.memoryIntegrity?.unsupportedMemoryItems.length ?? "n/a"} |`,
    );
  }

  lines.push(
    "",
    "Token counts in offline runs are provider-neutral estimates (UTF-8 bytes / 4), not provider billing records.",
    "",
  );
  return lines.join("\n");
}
