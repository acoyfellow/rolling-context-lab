#!/usr/bin/env bun
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { markdownReport } from "./report";
import { loadConfig, runExperiment } from "./runner";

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
const result = await runExperiment(absoluteConfig);
const output = resolve(dirname(absoluteConfig), "..", config.output);
const markdown = output.replace(/\.json$/, ".md");

await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(result, null, 2)}\n`);
await writeFile(markdown, markdownReport(result));

console.log(markdownReport(result));
console.log(`JSON: ${output}`);
console.log(`Markdown: ${markdown}`);
