# Contributing

Thank you for helping make context-compaction claims easier to verify.

## Setup

```bash
bun install
bun run check
bun run smoke
```

## Pull requests

Keep changes bounded. A pull request should explain:

- the question it tests;
- the strategy, fixture, evaluator, or accounting behavior changed;
- how raw events are kept separate from rendered model context;
- the command that reproduces the result;
- limitations and failed runs.

Run before opening a pull request:

```bash
bun run format:check
bun run check
bun run smoke
git diff --check
```

## Experiment evidence

A result is acceptable only when it includes:

- exact configuration;
- model and provider identifier for live runs;
- prompts or strategy implementation;
- raw machine-readable output;
- token accounting split between main model and compactor where available;
- repeated runs when model variance matters;
- an explicit statement of what the experiment does not show.

Do not convert the oracle fixture score into a model-performance claim. Do not commit private prompts, API keys, customer data, or proprietary transcripts.

## Adding a strategy

Implement `ContextStrategy` from `src/types.ts` and add tests that prove:

1. rendered context respects its declared budget or explicitly identifies itself as a control;
2. evicted raw event IDs are not exposed through the raw tail;
3. compactor usage is counted;
4. corrections, negative constraints, and supersession have defined behavior.

## Reporting findings

Prefer plain observations over broad conclusions. “Strategy A retained 8/10 planted constraints in this fixture” is useful. “Continuous memory solves context” is not supported by one fixture.
