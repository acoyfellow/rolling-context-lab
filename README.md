# rolling-context-lab

**A benchmark for the thing that decides what your AI agent remembers.**

Long-running agents forget decisions, retry failed approaches, and drag around thousands of stale tokens. “Just summarize the conversation” sounds simple—but summaries cost model calls, lose information, and sometimes become too large to fit their own budget.

This repo replays the same agent trajectory through six memory strategies and measures what each one remembers, costs, and breaks.

## Why should I care?

Because a smaller prompt is not automatically cheaper.

If you summarize after every event, the compactor may cost more than the context it saves. If you keep everything, every later model call gets more expensive. If you use a structured memory schema, the schema itself can exceed a tight context budget.

This lab turns those trade-offs into data.

## TL;DR

Across **225 controlled benchmark runs** using OpenAI-, Anthropic-, and Google-family models:

- **Summarizing only when context overflowed worked best overall.**
- Rebuilding fresh context at checkpoints was also Pareto-competitive.
- Rolling summaries retained the same information but used about **2.6× more compactor tokens**.
- Structured memory was the most expensive strategy and failed **4 of 5** times at the central footprint.
- Full context remembered everything, but produced a context about **76× larger** than threshold summarization.

**The practical takeaway: compact when you need to, not merely because you can.**

That result applies to the adversarial synthetic trajectory tested here. The attempted real-trajectory benchmark did not pass its validity control, so this repo makes no real-session or universal strategy claim.

## The experiment

The benchmark replays a generated 64-event agent trajectory containing superseded decisions, distractors, noisy tool output, failed approaches, and a deliberate recency trap.

| Strategy              | What it does                                                                |
| --------------------- | --------------------------------------------------------------------------- |
| **Full context**      | Keeps every event                                                           |
| **Recency baseline**  | Keeps only the newest raw events                                            |
| **Threshold summary** | Summarizes when context overflows                                           |
| **Fresh context**     | Rebuilds context at checkpoints                                             |
| **Rolling summary**   | Rewrites a prose summary after every event                                  |
| **Structured memory** | Updates typed goals, decisions, failures, and constraints after every event |

Ground truth comes from event order—not keyword matching or a judge model's opinion.

### Central comparison

OpenAI-family compactor, Anthropic-family judge, 6K window, 25% active-context budget:

| Strategy      |            Retention | Compactor calls | Compactor tokens | Final context | Failures |
| ------------- | -------------------: | --------------: | ---------------: | ------------: | -------: |
| Recency       |                 0.00 |               0 |                0 |         1,227 |      0/5 |
| **Threshold** |             **1.00** |          **11** |       **18,210** |       **258** |  **0/5** |
| **Fresh**     |             **1.00** |          **11** |       **18,718** |         1,026 |  **0/5** |
| Rolling       |                 1.00 |              64 |           48,760 |           381 |      0/5 |
| Structured    | 1.00 when successful |              64 |          100,882 |         1,216 |      4/5 |
| Full context  |                 1.00 |               0 |                0 |        19,585 |      0/5 |

A separate 135-cell sweep crossed three compactor families with three judge families. The direction held in both same-family and cross-family evaluations:

| Strategy  | Cells | Mean retention [95% CI] |
| --------- | ----: | ----------------------: |
| Recency   |    45 |       0.00 [0.00, 0.00] |
| Threshold |    45 |       0.99 [0.98, 1.00] |
| Fresh     |    45 |       1.00 [1.00, 1.00] |

## Try it

You do not need provider credentials to regenerate the committed reports.

```bash
git clone https://github.com/acoyfellow/rolling-context-lab.git
cd rolling-context-lab
bun install
bun run check
bun run results:expanded
bun run results:validation
```

Read these next:

- [`results/expanded/REPORT.md`](results/expanded/REPORT.md) — full experiment tables
- [`docs/FINDINGS.md`](docs/FINDINGS.md) — interpretation and methodology
- [`results/validation/REPORT.md`](results/validation/REPORT.md) — rejected real-trajectory probes

## What counts as cost?

The **compactor** manages production context. The **judge** measures the benchmark.

A 64-event rolling run normally makes 64 compactor calls plus one final judge call. Threshold summarization calls the compactor only on overflow. Full context and recency make no compactor calls.

Reports keep compactor usage, judge overhead, retries, served models, latency, and failures separate. The trajectory is recorded and replayed; no model regenerates every conversation turn.

## Why publish failed probes?

Memory benchmarks are surprisingly easy to game by accident.

Seven probes derived from sanitized, user-owned Pi sessions were rejected for problems including guessable labels, answer leaks, overlapping candidates, filename priors, and predictive alias ordering. The final recency-only control still scored above the preregistered ceiling, so those runs were not used for a strategy claim.

They remain in [`results/validation/`](results/validation/) as a failure ledger. Raw private sessions are not published.

## Bring your own models

Requires [Bun](https://bun.sh/) 1.2+.

```bash
export OPENAI_API_KEY=...
export ANTHROPIC_API_KEY=...
export GOOGLE_API_KEY=...
```

Or use an explicit OpenAI-compatible endpoint:

```bash
export OPENAI_COMPATIBLE_BASE_URL=https://api.example.com/v1
export OPENAI_COMPATIBLE_API_KEY=...
```

The repo contains no private endpoint defaults and never reads local authentication stores.

## What's in the repo?

```text
results/expanded/       successful study + raw artifacts
results/validation/     rejected probes + failure ledger
fixtures/               generated and sanitized trajectories
experiments/            cross-family and resumable runners
src/                    strategies, providers, truth, matrix logic
tools/                  reports, sanitization, leak scans
tests/                  validity, privacy, provider, integrity gates
```

## License

[MIT](LICENSE)
