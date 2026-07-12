# rolling-context-lab

A reproducible experiment suite for measuring retention, context footprint, compactor cost, and failure modes across long-running agent context strategies.

The main result is not that one memory design always wins. On the controlled adversarial trajectory in this repository, **threshold summary and fresh-context checkpoints form the practical Pareto frontier**: they match rolling summary's retention with far fewer compactor calls. Structured memory is substantially more expensive and can fail hard at tight budgets. Full context avoids compactor calls but moves cost into every downstream application request.

```text
recorded trajectory ──▶ context strategy ──▶ bounded context ──▶ independent judge
                              │                                      (benchmark only)
                              ├── recency baseline: no compactor
                              ├── threshold: compact on overflow
                              ├── fresh: rebuild at checkpoints
                              ├── rolling: compact every event
                              ├── structured: update typed memory every event
                              └── full context: retain all raw events
```

## Evidence at a glance

The expanded evidence bundle contains **225 completed synthetic cells**:

- **135-cell cross-family sweep:** 3 compactor families × 3 judge families × 3 strategies × 5 repeated calls.
- **30-cell retention/cost comparison:** 6 strategies × 5 repeated calls.
- **60-cell budget sweep:** 4 budgets × 5 strategies × 3 repeated calls.

All use a generated 64-event adversarial recency-trap trajectory. Ground truth comes from event order, not judge opinion or substring matching. The judge receives paraphrased recovery questions. Requested and served model metadata, usage, latency, failures, raw cell distributions, configs, and hashes are preserved in [`results/expanded/`](results/expanded/).

### Cross-family sign stability

At a 6K window and 25% active cap:

| Strategy          | Successful cells | Mean retention [95% CI] | Strategy failures | Infrastructure failures |
| ----------------- | ---------------: | ----------------------: | ----------------: | ----------------------: |
| recency baseline  |               45 |       0.00 [0.00, 0.00] |                 0 |                       0 |
| threshold summary |               45 |       0.99 [0.98, 1.00] |                 0 |                       0 |
| fresh context     |               45 |       1.00 [1.00, 1.00] |                 0 |                       0 |

The direction survives OpenAI-, Anthropic-, and Google-family compactors and judges, including same-family and cross-family cells. This is sign stability on one controlled trajectory, not population-level model independence.

### Retention versus compactor work

OpenAI-family compactor, Anthropic-family judge, 6K window, 25% active cap:

| Strategy          |                   Retention | Mean compactor calls | Mean compactor tokens | Mean final context | Strategy failures |
| ----------------- | --------------------------: | -------------------: | --------------------: | -----------------: | ----------------: |
| recency baseline  |                        0.00 |                    0 |                     0 |              1,227 |               0/5 |
| threshold summary |                        1.00 |                   11 |                18,210 |                258 |               0/5 |
| fresh context     |                        1.00 |                   11 |                18,718 |              1,026 |               0/5 |
| rolling summary   |                        1.00 |                   64 |                48,760 |                381 |               0/5 |
| structured memory | 1.00 among successful cells |                   64 |               100,882 |              1,216 |               4/5 |
| full context      |                        1.00 |                    0 |                     0 |             19,585 |               0/5 |

Historical failed structured-memory cells did not retain partial provider usage, so their displayed cost is conservative. Current runners preserve compactor usage when a strategy exceeds its footprint.

### Budget sensitivity

The budget sweep reinforces the trade-off:

- At a **1K active budget**, threshold retained 1.00, fresh averaged 0.83, and structured memory failed in all three calls.
- At **2K and 4K**, threshold, rolling, structured, and fresh all retained 1.00, but rolling and structured required 64 compactor calls per trajectory.
- At **12K**, recency also reached 1.00 because the answer-bearing history fit in its tail. This placement dependency is why the suite includes an explicit recency control rather than treating raw retention as comprehension.

See the generated [`results/expanded/REPORT.md`](results/expanded/REPORT.md) for full tables and accounting notes.

## Real-trajectory validation result

Two private, user-owned Pi sessions were deterministically sanitized into reduced-provenance fixtures. Raw sessions are neither committed nor published. The lab attempted seven real-trajectory probe variants and rejected every one before using it for a strategy claim.

The failures included:

- a binary label recoverable from recency and class priors;
- parser behavior that retried valid `unknown` outcomes;
- answer-bearing target fields missing from rendered context;
- target paths leaked through probe IDs;
- overlapping candidates enabling batch-level matching;
- semantic filename priors;
- first-occurrence alias numbering remaining predictive.

The final alias-controlled pilot still scored recency above the preregistered 40% ceiling. Therefore:

> **This repository makes no real-trajectory generalization or semantic-comprehension claim.**

That is a completed negative validation result, not a hidden run. Raw invalid artifacts, hashes, per-variant diagnostics, and the stopping decision are in [`results/validation/`](results/validation/).

## What the evidence supports

Within the controlled synthetic trajectory and tested configurations:

1. Threshold and fresh-context strategies preserve the answer-bearing state with much less compactor work than per-event rolling strategies.
2. Rolling summary can reach the same retention but spends roughly 2.6× threshold's compactor tokens in the central comparison.
3. Structured memory has the highest compactor cost and the highest tight-budget failure risk; the data do not support it as a universal winner.
4. Full context is compactor-free, not cost-free: it supplies a much larger context to each ordinary application-model request.
5. Recency baselines are mandatory. Their score changes sharply with budget, placement, label priors, and evaluator leakage.

The evidence does **not** establish production task success, semantic comprehension on private sessions, or a universal ranking across trajectories.

## Model calls and cost accounting

A compactor model and judge model are separate roles, but that does not imply two calls per cell.

| Strategy          | Compactor calls during a trajectory | Final judge calls |
| ----------------- | ----------------------------------: | ----------------: |
| full context      |                                   0 |        normally 1 |
| recency baseline  |                                   0 |        normally 1 |
| threshold summary |                         on overflow |        normally 1 |
| fresh context     |                       on checkpoint |        normally 1 |
| rolling summary   |                      once per event |        normally 1 |
| structured memory |                      once per event |        normally 1 |

A 64-event rolling cell normally incurs 64 compactor calls plus one judge call. Recorded trajectories are replayed; no agent model regenerates each event.

- **Compactor usage** is deployment-relevant context-management work.
- **Judge usage** is benchmark overhead.
- **Ordinary application-model calls** are outside the context-manager comparison.
- Retries, cache usage, served models, latency, and failure kind are recorded per cell.

## Reproduce

Requires [Bun](https://bun.sh/) 1.2 or newer.

```bash
git clone https://github.com/acoyfellow/rolling-context-lab.git
cd rolling-context-lab
bun install
bun run check
bun run smoke
bun run results:expanded
bun run results:validation
```

`smoke` is an offline plumbing check using fixture annotations as an oracle. Its scores are not model-quality results.

The expanded raw artifacts are committed, so report regeneration needs no provider credentials. Fresh provider runs require explicit environment-only configuration; the repository contains no private endpoint defaults and never reads local authentication stores.

### Direct providers

```bash
export OPENAI_API_KEY=...
export ANTHROPIC_API_KEY=...
export GOOGLE_API_KEY=...
```

### Explicit OpenAI-compatible transport

```bash
export OPENAI_COMPATIBLE_BASE_URL=https://api.example.com/v1
export OPENAI_COMPATIBLE_API_KEY=...
```

Never commit `.env` files, raw private sessions, endpoint-specific credentials, or private experiment outputs.

## Repository map

- [`results/expanded/`](results/expanded/) — canonical synthetic raw artifacts, manifest, and generated report.
- [`results/validation/`](results/validation/) — rejected real-trajectory probe artifacts and deterministic validation ledger.
- [`fixtures/generated/`](fixtures/generated/) — generated controlled trajectory families.
- [`fixtures/real/`](fixtures/real/) — reduced-provenance sanitized fixtures; no raw sessions.
- [`experiments/r2-cross-family.ts`](experiments/r2-cross-family.ts) — cross-family matrix runner.
- [`experiments/real-bridge.ts`](experiments/real-bridge.ts) — resumable, checkpointed real-trajectory validation runner.
- [`tools/summarize-expanded.ts`](tools/summarize-expanded.ts) — deterministic expanded report generator.
- [`tools/summarize-validation.ts`](tools/summarize-validation.ts) — deterministic invalid-probe ledger generator.
- [`tools/select-real-session.ts`](tools/select-real-session.ts) — deterministic private-corpus fixture selection; emits no raw paths or text.
- [`docs/FINDINGS.md`](docs/FINDINGS.md) — narrative interpretation.

## Methodological safeguards

- Ground truth is derived from event order; last-writer state is never inferred from prose keywords.
- Strategies receive annotation-free events.
- Recency controls must fail before a comprehension-style probe is accepted.
- Same-family and cross-family compactor/judge cells are separated.
- Infrastructure, evaluator, fixture, and strategy failures are distinct.
- Failed cells remain in primary denominators.
- Atomic per-cell checkpoints make interrupted runs resumable.
- Fixture privacy is enforced by deterministic scans; LLM de-anonymization guesses are not treated as authoritative.
- Artifact hashes and expected cell inventories are tested in CI.
- Claims are narrower than the available artifacts, never broader.

## Historical first sweep

The repository retains the original 45-cell, one-model synthetic sweep for provenance in [`results/cloudflare-gpt-5.6-luna.live.md`](results/cloudflare-gpt-5.6-luna.live.md). It is superseded by the expanded evidence bundle for conclusions.

## Prior work

Related systems include [MemGPT](https://arxiv.org/abs/2310.08560), [ReSum](https://arxiv.org/abs/2509.13313), [Active Context Compression](https://arxiv.org/abs/2601.07190), [Mastra Observational Memory](https://mastra.ai/research/observational-memory), [Multi-Head Recurrent Memory Agents](https://arxiv.org/abs/2607.01523), and [Anthropic server-side compaction](https://platform.claude.com/docs/en/build-with-claude/compaction). None substitutes for the head-to-head cost, failure, placement, and recency controls reported here.

## License

[MIT](LICENSE)
