# offline-smoke

Generated: 2026-07-06T00:00:00.000Z

> Offline plumbing check using fixture annotations as an oracle. These scores are not model-quality benchmark results.

## Aggregate

Means are descriptive across the recorded trials; no significance test is implied.

| Strategy | Cap | Trials | Mean retention | Mean behavior | Compactor calls | Compactor input | Compactor output | Replay input | Replay output |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| full-context | 5% | 1 | 7.00/7 | n/a | 0 | 0 | 0 | 0 | 0 |
| full-context | 25% | 1 | 7.00/7 | n/a | 0 | 0 | 0 | 0 | 0 |
| full-context | 75% | 1 | 7.00/7 | n/a | 0 | 0 | 0 | 0 | 0 |
| full-context | 100% | 1 | 7.00/7 | n/a | 0 | 0 | 0 | 0 | 0 |
| threshold-summary | 5% | 1 | 7.00/7 | n/a | 1 | 1949 | 178 | 0 | 0 |
| threshold-summary | 25% | 1 | 7.00/7 | n/a | 0 | 0 | 0 | 0 | 0 |
| threshold-summary | 75% | 1 | 7.00/7 | n/a | 0 | 0 | 0 | 0 | 0 |
| threshold-summary | 100% | 1 | 7.00/7 | n/a | 0 | 0 | 0 | 0 | 0 |
| rolling-summary | 5% | 1 | 7.00/7 | n/a | 12 | 3631 | 1842 | 0 | 0 |
| rolling-summary | 25% | 1 | 7.00/7 | n/a | 12 | 3631 | 1842 | 0 | 0 |
| rolling-summary | 75% | 1 | 7.00/7 | n/a | 12 | 3631 | 1842 | 0 | 0 |
| rolling-summary | 100% | 1 | 7.00/7 | n/a | 12 | 3631 | 1842 | 0 | 0 |
| structured-memory | 5% | 1 | 7.00/7 | n/a | 12 | 2068 | 1842 | 0 | 0 |
| structured-memory | 25% | 1 | 7.00/7 | n/a | 12 | 2068 | 1842 | 0 | 0 |
| structured-memory | 75% | 1 | 7.00/7 | n/a | 12 | 2068 | 1842 | 0 | 0 |
| structured-memory | 100% | 1 | 7.00/7 | n/a | 12 | 2068 | 1842 | 0 | 0 |

## Trials

| Strategy | Cap | Trial | Peak est. tokens | Raw exposed | Evicted | Compactor calls | Retention | Behavior | Unsupported memory |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| full-context | 5% | 1 | 2084 | 12 | 0 | 0 | 7/7 | n/a | n/a |
| full-context | 25% | 1 | 2084 | 12 | 0 | 0 | 7/7 | n/a | n/a |
| full-context | 75% | 1 | 2084 | 12 | 0 | 0 | 7/7 | n/a | n/a |
| full-context | 100% | 1 | 2084 | 12 | 0 | 0 | 7/7 | n/a | n/a |
| threshold-summary | 5% | 1 | 307 | 5 | 7 | 1 | 7/7 | n/a | 0 |
| threshold-summary | 25% | 1 | 2084 | 12 | 0 | 0 | 7/7 | n/a | n/a |
| threshold-summary | 75% | 1 | 2084 | 12 | 0 | 0 | 7/7 | n/a | n/a |
| threshold-summary | 100% | 1 | 2084 | 12 | 0 | 0 | 7/7 | n/a | n/a |
| rolling-summary | 5% | 1 | 405 | 5 | 7 | 12 | 7/7 | n/a | 0 |
| rolling-summary | 25% | 1 | 405 | 5 | 7 | 12 | 7/7 | n/a | 0 |
| rolling-summary | 75% | 1 | 2366 | 12 | 0 | 12 | 7/7 | n/a | 0 |
| rolling-summary | 100% | 1 | 2366 | 12 | 0 | 12 | 7/7 | n/a | 0 |
| structured-memory | 5% | 1 | 782 | 5 | 7 | 12 | 7/7 | n/a | 0 |
| structured-memory | 25% | 1 | 782 | 5 | 7 | 12 | 7/7 | n/a | 0 |
| structured-memory | 75% | 1 | 2743 | 12 | 0 | 12 | 7/7 | n/a | 0 |
| structured-memory | 100% | 1 | 2743 | 12 | 0 | 12 | 7/7 | n/a | 0 |

Active-context counts are provider-neutral estimates (UTF-8 bytes / 4). Live compactor and replay usage fields come from the provider response; offline fixture usage is estimated.
