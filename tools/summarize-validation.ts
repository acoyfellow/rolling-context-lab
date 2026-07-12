#!/usr/bin/env bun

import { createHash } from "node:crypto";
import { readdirSync, writeFileSync } from "node:fs";

const DIR = "results/validation";
const reasons: Record<string, string> = {
  "01-binary-recency.invalid.json":
    "Binary labels were recoverable from recency/class priors.",
  "02-v2-parser-aborted.invalid.json":
    "Aborted after the evaluator treated unknown answers as parser failures.",
  "03-signature-free-generation.invalid.json":
    "Answer-bearing targets were absent from context; signatures remained guessable.",
  "04-target-id-leak.invalid.json":
    "Probe IDs directly contained the correct target.",
  "05-cross-probe-overlap.invalid.json":
    "Overlapping candidate sets enabled batch-level matching.",
  "06-semantic-prior.invalid.json":
    "Filename and target priors kept recency above the preregistered floor.",
  "07-alias-order-prior.invalid.json":
    "First-occurrence alias numbering remained predictive; recency still failed the gate.",
};

interface Cell {
  fixtureId: string;
  strategy: string;
  retention: number;
  failureKind?: string;
}

const files = readdirSync(DIR)
  .filter((file) => file.endsWith(".invalid.json"))
  .sort();
const entries = [];
for (const file of files) {
  const path = `${DIR}/${file}`;
  const bytes = await Bun.file(path).arrayBuffer();
  const artifact = JSON.parse(new TextDecoder().decode(bytes)) as {
    status?: string;
    expectedCells?: number;
    cells?: Cell[];
  };
  const cells = artifact.cells ?? [];
  const groups: Record<string, { n: number; mean: number; failures: number }> =
    {};
  for (const cell of cells) {
    const key = `${cell.fixtureId}/${cell.strategy}`;
    const group = groups[key] ?? { n: 0, mean: 0, failures: 0 };
    group.n += 1;
    group.mean += cell.retention;
    if (cell.failureKind) group.failures += 1;
    groups[key] = group;
  }
  for (const group of Object.values(groups)) group.mean /= group.n;
  entries.push({
    file,
    sha256: createHash("sha256").update(Buffer.from(bytes)).digest("hex"),
    bytes: bytes.byteLength,
    status: artifact.status ?? "unknown",
    expectedCells: artifact.expectedCells ?? cells.length,
    cells: cells.length,
    reason: reasons[file] ?? "Unclassified validation failure.",
    groups,
  });
}

const manifest = {
  schemaVersion: 1,
  generatedBy: "bun tools/summarize-validation.ts",
  conclusion:
    "No real-trajectory probe passed the preregistered recency/full-context discrimination gate.",
  artifacts: entries,
};
writeFileSync(`${DIR}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);

const rows = entries.map((entry) => {
  const groupText = Object.entries(entry.groups)
    .filter(
      ([key]) =>
        key.endsWith("/recency-baseline") || key.endsWith("/full-context"),
    )
    .map(([key, value]) => `${key}=${value.mean.toFixed(2)}`)
    .join("; ");
  return `| [${entry.file}](./${entry.file}) | ${entry.cells}/${entry.expectedCells} | ${entry.reason} | ${groupText || "n/a"} |`;
});

const report = `# Real-trajectory validation ledger

Generated deterministically by \`bun tools/summarize-validation.ts\`.

None of these artifacts supports a context-strategy retention claim. They are committed because failed validity checks are evidence: each iteration exposed a shortcut, parser problem, missing answer-bearing context, or an empirically high recency floor.

| Artifact | Cells | Why invalid | Diagnostic recency/full-context means |
| --- | ---: | --- | --- |
${rows.join("\n")}

## Stopping decision

The synthetic adversarial experiments remain valid within their declared scope. The attempted sanitized real-trajectory bridge did **not** produce a discriminating probe: the final alias-controlled pilot still scored recency above the preregistered 40% ceiling. The repository therefore makes no real-trajectory generalization or semantic-comprehension claim.

This is a completed negative validation result, not a hidden or averaged-away experiment. A new real-trajectory claim would require a separately preregistered construct and new evidence; it is outside the result set reported here.
`;
writeFileSync(`${DIR}/REPORT.md`, report);
console.log(`summarized ${entries.length} validation artifacts`);
