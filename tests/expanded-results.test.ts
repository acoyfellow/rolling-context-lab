import { createHash } from "node:crypto";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

interface ManifestArtifact {
  id: string;
  file: string;
  sha256: string;
  cells: number;
}

interface Manifest {
  artifacts: ManifestArtifact[];
}

interface Cell {
  strategy: string;
  judgeServed: string;
  compactorCalls: number;
  compactorServed: string[];
  error?: string;
  failureKind?: "strategy" | "infra";
}

const ROOT = "results/expanded";
const manifest = JSON.parse(
  readFileSync(`${ROOT}/manifest.json`, "utf8"),
) as Manifest;

for (const artifact of manifest.artifacts) {
  test(`${artifact.id} raw artifact matches its manifest`, () => {
    const bytes = readFileSync(`${ROOT}/${artifact.file}`);
    const digest = createHash("sha256").update(bytes).digest("hex");
    const cells = JSON.parse(bytes.toString("utf8")) as Cell[];

    expect(digest).toBe(artifact.sha256);
    expect(cells).toHaveLength(artifact.cells);
    expect(cells.filter((cell) => cell.failureKind === "infra")).toHaveLength(
      0,
    );
    expect(
      cells
        .filter((cell) => !cell.error)
        .every((cell) => cell.judgeServed.length > 0),
    ).toBe(true);
    expect(
      cells
        .filter((cell) => !cell.error && cell.compactorCalls > 0)
        .every((cell) => cell.compactorServed.length > 0),
    ).toBe(true);
  });
}

test("expanded artifacts contain no private host or credential material", () => {
  const content = manifest.artifacts
    .map((artifact) => readFileSync(`${ROOT}/${artifact.file}`, "utf8"))
    .join("\n");
  const forbidden = [
    /\.cfdata\.org/i,
    /\.cloudflare\.dev/i,
    /\/Users\//,
    /(?:sk-|ghp_|glpat-)[A-Za-z0-9_-]{16,}/,
    /Bearer\s+[A-Za-z0-9._-]{16,}/i,
  ];
  for (const pattern of forbidden) expect(content).not.toMatch(pattern);
});
