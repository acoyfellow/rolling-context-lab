# Expanded experiment report

Generated deterministically by `bun tools/summarize-expanded.ts` from the raw JSON artifacts and `manifest.json` in this directory.

> Compactor usage is deployment-relevant context-management work. Judge usage is benchmark-only measurement overhead. Recorded trajectories are not regenerated with model calls.

## Cross-family sign stability

135 cells: 3 compactor families × 3 judge families × 3 strategies × 5 trials. Synthetic adversarial recency-trap, 6K window, 25% active cap.

| Strategy | Judge relation | Successful n | Retention mean [95% CI] | Strategy failures | Infra failures |
| --- | --- | ---: | ---: | ---: | ---: |
| recency-baseline | cross-family | 30 | 0.00 [0.00, 0.00] | 0 | 0 |
| recency-baseline | same-family | 15 | 0.00 [0.00, 0.00] | 0 | 0 |
| threshold-summary | cross-family | 30 | 0.99 [0.98, 1.00] | 0 | 0 |
| threshold-summary | same-family | 15 | 1.00 [1.00, 1.00] | 0 | 0 |
| fresh-context | cross-family | 30 | 1.00 [1.00, 1.00] | 0 | 0 |
| fresh-context | same-family | 15 | 1.00 [1.00, 1.00] | 0 | 0 |

## Retention/cost comparison

30 cells: 6 strategies × 5 trials. OpenAI compactor, Anthropic judge, 6K window, 25% active cap.

> Historical failed cells did not preserve partial compactor usage. They are excluded from token/call means and reported as failures; their missing spend makes the displayed failed-strategy cost conservative. The current runner preserves usage on footprint failures.

| Strategy | Successful n | Retention mean [95% CI] | Mean compactor calls | Mean compactor tokens | Mean judge tokens | Mean final context | Strategy failures | Infra failures |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| recency-baseline | 5 | 0.00 [0.00, 0.00] | 0 | 0 | 1,931 | 1,227 | 0 | 0 |
| threshold-summary | 5 | 1.00 [1.00, 1.00] | 11 | 18,210 | 601 | 258 | 0 | 0 |
| rolling-summary | 5 | 1.00 [1.00, 1.00] | 64 | 48,760 | 796 | 381 | 0 | 0 |
| structured-memory | 1 | 1.00 [n=1] | 64 | 100,882 | 2,165 | 1,216 | 4 | 0 |
| fresh-context | 5 | 1.00 [1.00, 1.00] | 11 | 18,718 | 1,664 | 1,026 | 0 | 0 |
| full-context | 5 | 1.00 [1.00, 1.00] | 0 | 0 | 27,651 | 19,585 | 0 | 0 |

## Budget sensitivity

60 cells: 4 budgets × 5 strategies × 3 trials. OpenAI compactor, Anthropic judge.

| Active budget | Strategy | Successful n | Retention mean [95% CI] | Mean compactor calls | Mean compactor tokens | Mean final context | Strategy failures | Infra failures |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | recency-baseline | 3 | 0.00 [0.00, 0.00] | 0 | 0 | 615 | 0 | 0 |
| 1,000 | threshold-summary | 3 | 1.00 [1.00, 1.00] | 16 | 21,218 | 260 | 0 | 0 |
| 1,000 | rolling-summary | 3 | 1.00 [1.00, 1.00] | 64 | 44,197 | 311 | 0 | 0 |
| 1,000 | structured-memory | 0 | n/a | n/a | n/a | n/a | 3 | 0 |
| 1,000 | fresh-context | 3 | 0.83 [0.12, 1.00] | 16 | 21,669 | 266 | 0 | 0 |
| 2,000 | recency-baseline | 3 | 0.00 [0.00, 0.00] | 0 | 0 | 1,834 | 0 | 0 |
| 2,000 | threshold-summary | 3 | 1.00 [1.00, 1.00] | 9 | 16,142 | 169 | 0 | 0 |
| 2,000 | rolling-summary | 3 | 1.00 [1.00, 1.00] | 64 | 44,755 | 291 | 0 | 0 |
| 2,000 | structured-memory | 3 | 1.00 [1.00, 1.00] | 64 | 96,074 | 1,234 | 0 | 0 |
| 2,000 | fresh-context | 3 | 1.00 [1.00, 1.00] | 9 | 16,955 | 189 | 0 | 0 |
| 4,000 | recency-baseline | 3 | 0.25 [0.25, 0.25] | 0 | 0 | 3,677 | 0 | 0 |
| 4,000 | threshold-summary | 3 | 1.00 [1.00, 1.00] | 5 | 14,493 | 865 | 0 | 0 |
| 4,000 | rolling-summary | 3 | 1.00 [1.00, 1.00] | 64 | 50,169 | 977 | 0 | 0 |
| 4,000 | structured-memory | 3 | 1.00 [1.00, 1.00] | 64 | 129,070 | 2,166 | 0 | 0 |
| 4,000 | fresh-context | 3 | 1.00 [1.00, 1.00] | 4 | 13,326 | 2,689 | 0 | 0 |
| 12,000 | recency-baseline | 3 | 1.00 [1.00, 1.00] | 0 | 0 | 11,654 | 0 | 0 |
| 12,000 | threshold-summary | 3 | 1.00 [1.00, 1.00] | 1 | 6,834 | 2,593 | 0 | 0 |
| 12,000 | rolling-summary | 3 | 1.00 [1.00, 1.00] | 64 | 47,445 | 2,810 | 0 | 0 |
| 12,000 | structured-memory | 3 | 1.00 [1.00, 1.00] | 64 | 116,036 | 4,067 | 0 | 0 |
| 12,000 | fresh-context | 3 | 1.00 [1.00, 1.00] | 1 | 8,351 | 7,477 | 0 | 0 |

## Scope

These three artifacts use one generated adversarial trajectory. They establish cross-family sign stability, budget sensitivity, and cost/failure behavior for that trajectory; they do not establish real-trajectory generalization. The separate resumable real-bridge experiment is the gate for that claim.
