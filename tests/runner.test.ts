import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { runExperiment } from "../src/runner";

test("offline experiment is reproducible and labeled as an oracle", async () => {
  const result = await runExperiment(resolve("experiments/smoke.json"));

  expect(result.runs).toHaveLength(16);
  expect(result.disclosure).toContain("not model-quality benchmark results");
  expect(result.runs.every((run) => run.probesTotal === 7)).toBe(true);

  const rolling = result.runs.find(
    (run) => run.strategy === "rolling-summary" && run.activePercent === 5,
  );
  expect(rolling?.compactionUsage.calls).toBe(12);
  expect(rolling?.evictedEvents).toBeGreaterThan(0);

  let checkpoints = 0;
  const resumed = await runExperiment(resolve("experiments/smoke.json"), {
    existingRuns: result.runs.slice(0, 5),
    onProgress: async () => {
      checkpoints += 1;
    },
  });
  expect(resumed.runs).toHaveLength(16);
  expect(checkpoints).toBe(11);
});
