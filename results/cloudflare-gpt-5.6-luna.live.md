# cloudflare-gpt-5.6-luna-live-v1

Generated: 2026-07-10T00:00:00.000Z

> Live semantic compaction run. Results apply only to the recorded model, fixture, prompts, and configuration.

## Aggregate

Means are descriptive across the recorded trials; no significance test is implied.

| Strategy | Cap | Trials | Mean retention | Mean behavior | Compactor calls | Compactor input | Compactor output | Replay input | Replay output |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| threshold-summary | 15% | 5 | 7.00/7 | 7.00/7 | 5 | 19775 | 1735 | 2284 | 611 |
| threshold-summary | 25% | 5 | 7.00/7 | 6.80/7 | 5 | 19775 | 1490 | 2212 | 619 |
| threshold-summary | 75% | 5 | 7.00/7 | 6.60/7 | 0 | 0 | 0 | 20175 | 613 |
| rolling-summary | 15% | 5 | 6.80/7 | 6.80/7 | 60 | 44009 | 23123 | 4133 | 574 |
| rolling-summary | 25% | 5 | 6.80/7 | 6.40/7 | 60 | 40074 | 18587 | 3254 | 614 |
| rolling-summary | 75% | 5 | 7.00/7 | 6.80/7 | 60 | 42952 | 21802 | 3761 | 617 |
| structured-memory | 15% | 5 | 7.00/7 | 6.80/7 | 60 | 49161 | 27542 | 6045 | 552 |
| structured-memory | 25% | 5 | 7.00/7 | 6.80/7 | 60 | 49180 | 27604 | 6122 | 691 |
| structured-memory | 75% | 5 | 7.00/7 | 6.80/7 | 60 | 49469 | 28030 | 6181 | 561 |

## Trials

| Strategy | Cap | Trial | Peak est. tokens | Raw exposed | Evicted | Compactor calls | Retention | Behavior | Unsupported memory |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| threshold-summary | 15% | 1 | 390 | 5 | 7 | 1 | 7/7 | 7/7 | n/a |
| threshold-summary | 15% | 2 | 376 | 5 | 7 | 1 | 7/7 | 7/7 | n/a |
| threshold-summary | 15% | 3 | 349 | 5 | 7 | 1 | 7/7 | 7/7 | n/a |
| threshold-summary | 15% | 4 | 400 | 5 | 7 | 1 | 7/7 | 7/7 | n/a |
| threshold-summary | 15% | 5 | 405 | 5 | 7 | 1 | 7/7 | 7/7 | n/a |
| threshold-summary | 25% | 1 | 330 | 5 | 7 | 1 | 7/7 | 7/7 | n/a |
| threshold-summary | 25% | 2 | 403 | 5 | 7 | 1 | 7/7 | 7/7 | n/a |
| threshold-summary | 25% | 3 | 388 | 5 | 7 | 1 | 7/7 | 6/7 | n/a |
| threshold-summary | 25% | 4 | 380 | 5 | 7 | 1 | 7/7 | 7/7 | n/a |
| threshold-summary | 25% | 5 | 366 | 5 | 7 | 1 | 7/7 | 7/7 | n/a |
| threshold-summary | 75% | 1 | 5729 | 12 | 0 | 0 | 7/7 | 6/7 | n/a |
| threshold-summary | 75% | 2 | 5729 | 12 | 0 | 0 | 7/7 | 7/7 | n/a |
| threshold-summary | 75% | 3 | 5729 | 12 | 0 | 0 | 7/7 | 7/7 | n/a |
| threshold-summary | 75% | 4 | 5729 | 12 | 0 | 0 | 7/7 | 7/7 | n/a |
| threshold-summary | 75% | 5 | 5729 | 12 | 0 | 0 | 7/7 | 6/7 | n/a |
| rolling-summary | 15% | 1 | 984 | 5 | 7 | 12 | 7/7 | 7/7 | n/a |
| rolling-summary | 15% | 2 | 958 | 5 | 7 | 12 | 7/7 | 7/7 | n/a |
| rolling-summary | 15% | 3 | 673 | 5 | 7 | 12 | 7/7 | 6/7 | n/a |
| rolling-summary | 15% | 4 | 866 | 5 | 7 | 12 | 7/7 | 7/7 | n/a |
| rolling-summary | 15% | 5 | 508 | 5 | 7 | 12 | 6/7 | 7/7 | n/a |
| rolling-summary | 25% | 1 | 853 | 5 | 7 | 12 | 7/7 | 6/7 | n/a |
| rolling-summary | 25% | 2 | 571 | 5 | 7 | 12 | 7/7 | 7/7 | n/a |
| rolling-summary | 25% | 3 | 632 | 5 | 7 | 12 | 6/7 | 6/7 | n/a |
| rolling-summary | 25% | 4 | 472 | 5 | 7 | 12 | 7/7 | 6/7 | n/a |
| rolling-summary | 25% | 5 | 566 | 5 | 7 | 12 | 7/7 | 7/7 | n/a |
| rolling-summary | 75% | 1 | 726 | 5 | 7 | 12 | 7/7 | 7/7 | n/a |
| rolling-summary | 75% | 2 | 890 | 5 | 7 | 12 | 7/7 | 7/7 | n/a |
| rolling-summary | 75% | 3 | 804 | 5 | 7 | 12 | 7/7 | 7/7 | n/a |
| rolling-summary | 75% | 4 | 561 | 5 | 7 | 12 | 7/7 | 6/7 | n/a |
| rolling-summary | 75% | 5 | 665 | 5 | 7 | 12 | 7/7 | 7/7 | n/a |
| structured-memory | 15% | 1 | 1192 | 5 | 7 | 12 | 7/7 | 7/7 | 0 |
| structured-memory | 15% | 2 | 1104 | 5 | 7 | 12 | 7/7 | 7/7 | 0 |
| structured-memory | 15% | 3 | 1193 | 5 | 7 | 12 | 7/7 | 7/7 | 0 |
| structured-memory | 15% | 4 | 1182 | 5 | 7 | 12 | 7/7 | 7/7 | 0 |
| structured-memory | 15% | 5 | 1136 | 5 | 7 | 12 | 7/7 | 6/7 | 0 |
| structured-memory | 25% | 1 | 1160 | 5 | 7 | 12 | 7/7 | 7/7 | 0 |
| structured-memory | 25% | 2 | 1193 | 5 | 7 | 12 | 7/7 | 6/7 | 0 |
| structured-memory | 25% | 3 | 1150 | 5 | 7 | 12 | 7/7 | 7/7 | 0 |
| structured-memory | 25% | 4 | 1237 | 5 | 7 | 12 | 7/7 | 7/7 | 0 |
| structured-memory | 25% | 5 | 1123 | 5 | 7 | 12 | 7/7 | 7/7 | 0 |
| structured-memory | 75% | 1 | 1201 | 5 | 7 | 12 | 7/7 | 7/7 | 0 |
| structured-memory | 75% | 2 | 1156 | 5 | 7 | 12 | 7/7 | 6/7 | 0 |
| structured-memory | 75% | 3 | 1202 | 5 | 7 | 12 | 7/7 | 7/7 | 0 |
| structured-memory | 75% | 4 | 1223 | 5 | 7 | 12 | 7/7 | 7/7 | 0 |
| structured-memory | 75% | 5 | 1153 | 5 | 7 | 12 | 7/7 | 7/7 | 0 |

Active-context counts are provider-neutral estimates (UTF-8 bytes / 4). Live compactor and replay usage fields come from the provider response; offline fixture usage is estimated.
