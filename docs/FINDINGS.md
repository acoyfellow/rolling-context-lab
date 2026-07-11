# What I found measuring continuous context compaction

Most agents compact context the same way: run until you approach the model
window, then summarize a big block at once. I wanted to test the inverse —
update a small working memory _throughout_ the run and keep only a short raw
tail — and actually measure the cost instead of assuming it wins.

So I built [`rolling-context-lab`](https://github.com/acoyfellow/rolling-context-lab):
a harness that runs one fixed trajectory through four context strategies and
records not just "did it remember" but what each strategy costs and how it
fails.

## The setup

- **One trajectory**: a ~5.7K-token synthetic coding session with planted
  goals, conventions, a corrected API (`Layer.sync` → `Layer.effect`), a
  read-only path that must not be retried, a decision plus its reason, a later
  decision that supersedes an earlier one, an unresolved question, and a pile
  of irrelevant tool noise.
- **One model**: `gpt-5.6-luna`, used as both the compactor and the separate
  replay model, run locally through an OpenAI-compatible gateway.
- **Three strategies under load**: threshold summary, rolling summary,
  structured rolling memory.
- **Three caps × 5 trials** in a 16K window, sized so the caps actually bind:
  15% and 25% force compaction, 75% has room to spare.
- **A blind wall**: the fixture's planted answers live in a separate oracle
  event log. The strategies and the model never see them; a test fails the
  build if a planted answer ever appears in a model request body.

## What the numbers said

Per-trial means over 5 trials:

| Strategy          | Cap | Retention | Behavior | Compactor calls | Compactor tokens | Active context |
| ----------------- | --: | --------: | -------: | --------------: | ---------------: | -------------: |
| threshold-summary | 15% |    7.00/7 |   7.00/7 |               1 |            4,302 |            384 |
| threshold-summary | 25% |    7.00/7 |   6.80/7 |               1 |            4,253 |            373 |
| threshold-summary | 75% |    7.00/7 |   6.60/7 |               0 |                0 |          5,729 |
| rolling-summary   | 15% |    6.80/7 |   6.80/7 |              12 |           13,426 |            797 |
| rolling-summary   | 25% |    6.80/7 |   6.40/7 |              12 |           11,732 |            618 |
| rolling-summary   | 75% |    7.00/7 |   6.80/7 |              12 |           12,950 |            729 |
| structured-memory | 15% |    7.00/7 |   6.80/7 |              12 |           15,340 |          1,161 |
| structured-memory | 25% |    7.00/7 |   6.80/7 |              12 |           15,356 |          1,172 |
| structured-memory | 75% |    7.00/7 |   6.80/7 |              12 |           15,499 |          1,187 |

Four things stood out:

1. **Continuous compaction shrinks active context, but you pay for it.**
   Rolling and structured memory held active context around 0.6K–1.2K tokens no
   matter the cap. Threshold carried the whole 5.7K transcript whenever it fit.
   The continuous strategies ran the compactor 12 times instead of 0–1, costing
   3–4× the compactor tokens to buy that smaller footprint.

2. **Structured memory was the safe one.** 7/7 retention and **zero integrity
   violations across all 45 cells** — no invented state, no stale superseded
   items still presented as active. It was also the most expensive.

3. **Rolling prose is where quality slipped.** Retention fell to 6.8/7 and
   behavioral replay to 6.4/7 at the 25% cap. That is the cumulative-distortion
   cost of rewriting one prose blob over and over, showing up as data rather
   than a hunch.

4. **Threshold only pays when it must.** At a 75% cap it never triggered and
   kept the full transcript live. At tighter caps it compacted once and dropped
   active context to ~380 tokens while holding 7/7.

## The honest caveat

This is **one model on one short, well-structured trajectory**. On an easy
transcript, everything preserves most of what matters, so the interesting
differences are in _cost and failure mode_, not headline accuracy. A general
ranking of context strategies needs longer, messier trajectories and more
models. That is exactly what the [roadmap](../README.md#experiment-roadmap)
covers, and the harness is built to run it.

What I am comfortable claiming today:

- Structured memory is the safest to compress aggressively.
- Rolling prose is the cheapest continuous option but the first to distort.
- Threshold is cheapest of all when the window has room — and does nothing
  useful when it doesn't.

## Why this exists

Every one of those rows is reusable exhaust. The run didn't just produce an
answer; it produced an eval, a config, a receipt, and a table the next
experiment starts from instead of re-deriving. That's the whole idea behind
["stacking tokens"](https://coey.dev): make each run leave behind something
that makes the next run cheaper, sharper, or more automated.

Reproduce it:

```bash
git clone https://github.com/acoyfellow/rolling-context-lab.git
cd rolling-context-lab && bun install
bun run smoke                                  # offline plumbing check
# live sweep needs a gateway token; see the README
bun run lab -- --config experiments/cloudflare-luna-live.json
```

Full artifact: [`results/cloudflare-gpt-5.6-luna.live.md`](../results/cloudflare-gpt-5.6-luna.live.md).
