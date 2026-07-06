#!/usr/bin/env bun
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { markdownReport } from "./report";
import { loadConfig, runExperiment } from "./runner";
import type { ExperimentResult } from "./types";

function valueAfter(flag: string): string | undefined {
  const index = Bun.argv.indexOf(flag);
  return index >= 0 ? Bun.argv[index + 1] : undefined;
}

const configPath = valueAfter("--config");
if (!configPath) {
  console.error("Usage: bun run lab -- --config experiments/smoke.json");
  process.exit(1);
}

const absoluteConfig = resolve(configPath);
const config = await loadConfig(absoluteConfig);
const output = resolve(dirname(absoluteConfig), "..", config.output);
const markdown = output.replace(/\.json$/, ".md");

async function writeResult(result: ExperimentResult): Promise<void> {
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(result, null, 2)}\n`);
  await writeFile(markdown, markdownReport(result));
}

let existing: ExperimentResult | undefined;
if (config.resume) {
  try {
    existing = JSON.parse(await readFile(output, "utf8")) as ExperimentResult;
    if (JSON.stringify(existing.config) !== JSON.stringify(config)) {
      throw new Error(
        "Cannot resume because the saved result configuration differs from the requested configuration",
      );
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

const result = await runExperiment(absoluteConfig, {
  ...(existing ? { existingRuns: existing.runs } : {}),
  onProgress: writeResult,
});
await writeResult(result);

console.log(markdownReport(result));
console.log(`JSON: ${output}`);
console.log(`Markdown: ${markdown}`);
