# What survived a broader context-compaction study

The original version of this lab suggested that continuously maintained structured memory might be the safest way to compress an agent trajectory. The expanded experiment does not support that simple conclusion.

Across 225 controlled synthetic cells, threshold summary and fresh-context checkpoints retained essentially all answer-bearing state while spending far less compactor work than per-event rolling strategies. Structured memory remained capable, but it was the most expensive design and the most likely to exceed a tight memory footprint.

## Experiment shape

The committed expanded bundle contains:

- 135 cells crossing three compactor families, three judge families, three strategies, and five repeated calls;
- 30 cells comparing six strategies on retention, context footprint, compactor work, and failures;
- 60 cells sweeping four active budgets across five strategies.

Every cell replays a recorded 64-event adversarial trajectory. The trajectory contains superseded decisions, distractors, noisy tools, and a recency trap. Ground truth is derived from event order. The judge answers paraphrased questions and does not decide what counts as correct.

## The central comparison

At a 6K window and 25% active budget:

| Strategy          |                   Retention | Mean compactor calls | Mean compactor tokens | Mean final context | Failures |
| ----------------- | --------------------------: | -------------------: | --------------------: | -----------------: | -------: |
| recency baseline  |                        0.00 |                    0 |                     0 |              1,227 |      0/5 |
| threshold summary |                        1.00 |                   11 |                18,210 |                258 |      0/5 |
| fresh context     |                        1.00 |                   11 |                18,718 |              1,026 |      0/5 |
| rolling summary   |                        1.00 |                   64 |                48,760 |                381 |      0/5 |
| structured memory | 1.00 among successful cells |                   64 |               100,882 |              1,216 |      4/5 |
| full context      |                        1.00 |                    0 |                     0 |             19,585 |      0/5 |

Three conclusions follow.

### 1. Updating memory every event was unnecessary here

Rolling summary made 64 compactor calls to reach the same retention as threshold summary at 11 calls. Its smaller final context did not compensate for roughly 2.6× the compactor tokens in the central comparison.

That does not prove rolling memory is never useful. It does show that “smaller active context” is not enough to establish efficiency. The compactor itself must be included in the bill.

### 2. Structured memory was not a universal safety winner

Structured memory retained the target state when it fit, but failed four of five central-comparison cells and all three 1K-budget cells. It also consumed roughly twice rolling summary's compactor tokens and more than five times threshold's in the central comparison.

The failure is operationally important: a typed schema can become a minimum footprint that the strategy cannot satisfy. Reporting only successful-cell retention would hide that behavior.

Historical failed cells omitted partial provider usage, so the displayed failed-strategy cost is conservative. The current runner preserves partial usage on footprint failures.

### 3. Full context moved rather than removed cost

Full context made no compactor calls and retained everything, but ended with roughly 19.6K tokens. That context would be supplied to ordinary downstream application-model requests. Judge tokens in this benchmark are measurement overhead; they are not a proxy for production application cost.

The relevant frontier is therefore multidimensional: retention, compactor work, downstream context, latency, and failure rate.

## Cross-family stability

The 135-cell sweep independently selected OpenAI-, Anthropic-, and Google-family compactors and judges.

| Strategy          | Successful cells | Retention mean [95% CI] |
| ----------------- | ---------------: | ----------------------: |
| recency baseline  |               45 |       0.00 [0.00, 0.00] |
| threshold summary |               45 |       0.99 [0.98, 1.00] |
| fresh context     |               45 |       1.00 [1.00, 1.00] |

The sign held in both same-family and cross-family cells. This reduces concern that one provider family merely preferred its own summary style. It does not turn one generated trajectory into a population sample.

## Budget and placement matter

At a 1K active budget, threshold retained 1.00, fresh averaged 0.83, and structured memory failed every call. At 12K, even recency retained 1.00 because the relevant history fit in the tail.

That movement is why this study treats recency as a validity control rather than another strategy to beat in a headline table. A probe is not testing long-range retention if its answer remains visible—or is cheaply guessable—from the retained tail.

## The real-trajectory bridge did not validate

The lab derived reduced-provenance fixtures from two private, user-owned Pi sessions. Raw sessions remain private. Seven probe variants were attempted and rejected:

1. Binary final-operation labels were recoverable from recency and class priors.
2. `unknown` answers were initially misclassified as parser failures.
3. Structured target fields existed in the fixture but were absent from rendered context.
4. Probe IDs leaked the correct target.
5. Overlapping candidate sets allowed batch-level matching.
6. Semantic filenames created target priors.
7. Opaque aliases still encoded first-occurrence order strongly enough for recency to exceed the 40% ceiling.

The final pilot produced:

| Fixture           | Recency | Full context |
| ----------------- | ------: | -----------: |
| coding/debug      |     5/7 |          6/7 |
| planning/research |     3/7 |          7/7 |

The preregistered recency ceiling was 40%; both recency cells exceeded it. The correct conclusion is not that recency memory is excellent. The probe remained structurally predictable.

Those artifacts are committed in [`results/validation/`](../results/validation/) with hashes and failure reasons. They support one conclusion: **the attempted real-trajectory construct was not discriminating enough to measure strategy retention.** They do not support a real-session strategy ranking.

## Final interpretation

For the controlled adversarial trajectory:

- threshold summary and fresh context are the Pareto candidates;
- rolling summary spends substantially more compactor work for similar retention;
- structured memory is costly and footprint-sensitive;
- full context avoids compaction but carries a large downstream context;
- recency, placement, parser behavior, and answer priors can invalidate an otherwise polished benchmark.

The study deliberately stops there. It reports a robust controlled result and a failed real-trajectory validation ledger, rather than converting a non-discriminating bridge into a generalization claim.

## Reproduction

```bash
bun install
bun run check
bun run results:expanded
bun run results:validation
```

Canonical artifacts:

- [`results/expanded/REPORT.md`](../results/expanded/REPORT.md)
- [`results/expanded/manifest.json`](../results/expanded/manifest.json)
- [`results/validation/REPORT.md`](../results/validation/REPORT.md)
- [`results/validation/manifest.json`](../results/validation/manifest.json)

Compactor usage is deployment-relevant context-management work. Judge usage is benchmark-only overhead. Recorded trajectories are replayed, not regenerated per trial.
