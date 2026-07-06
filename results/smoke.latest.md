# offline-smoke

Generated: 2026-07-06T00:00:00.000Z

> Offline plumbing check using fixture annotations as an oracle. These scores are not model-quality benchmark results.

| Strategy | Active cap | Peak est. tokens | Raw events exposed | Evicted | Compactor calls | Probe retention | Unsupported memory |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| full-context | 5% | 2084 | 12 | 0 | 0 | 7/7 | n/a |
| full-context | 25% | 2084 | 12 | 0 | 0 | 7/7 | n/a |
| full-context | 75% | 2084 | 12 | 0 | 0 | 7/7 | n/a |
| full-context | 100% | 2084 | 12 | 0 | 0 | 7/7 | n/a |
| threshold-summary | 5% | 307 | 5 | 7 | 1 | 7/7 | 0 |
| threshold-summary | 25% | 2084 | 12 | 0 | 0 | 7/7 | n/a |
| threshold-summary | 75% | 2084 | 12 | 0 | 0 | 7/7 | n/a |
| threshold-summary | 100% | 2084 | 12 | 0 | 0 | 7/7 | n/a |
| rolling-summary | 5% | 405 | 5 | 7 | 12 | 7/7 | 0 |
| rolling-summary | 25% | 405 | 5 | 7 | 12 | 7/7 | 0 |
| rolling-summary | 75% | 2366 | 12 | 0 | 12 | 7/7 | 0 |
| rolling-summary | 100% | 2366 | 12 | 0 | 12 | 7/7 | 0 |
| structured-memory | 5% | 782 | 5 | 7 | 12 | 7/7 | 0 |
| structured-memory | 25% | 782 | 5 | 7 | 12 | 7/7 | 0 |
| structured-memory | 75% | 2743 | 12 | 0 | 12 | 7/7 | 0 |
| structured-memory | 100% | 2743 | 12 | 0 | 12 | 7/7 | 0 |

Token counts in offline runs are provider-neutral estimates (UTF-8 bytes / 4), not provider billing records.
