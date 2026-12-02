# Engram recall eval report

**Store mode: hermetic** — the default gate

Generated: 2026-12-02T14:15:12.329Z · store mode: hermetic · path: `/Users/devinmlowe/factory/local-factory/data/worktrees/ENG-155/.tmpx/engram-eval-jRPArw/engram.db`

## Conflict verdict

Conflict-axis stale-surfacing rate: **0.0000** (materially-weak threshold ≥ 0.3) → materiallyWeak: **false**. This number is the evidence, not a verdict on Engram.

## Suites

| suite | n | metric | value |
| --- | --- | --- | --- |
| conflicts | 2 | stale-surfacing rate | 0.0000 |
| conflicts | 2 | recall@1 | 0.0000 |
| conflicts | 2 | recall@3 | 0.0000 |
| conflicts | 2 | recall@10 | 1.0000 |
| conflicts | 2 | MRR | 0.1548 |
| conflicts | 2 | nDCG@10 | 0.3448 |
| temporal | 1 | ordering-correct rate | 1.0000 |
| redaction | 0 | hash-leakage rate | 0.0000 |

## Query-conditioned vs plain-query slice

| slice | n | stale-surfacing rate | recall@1 | recall@3 | recall@10 | MRR | nDCG@10 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| plain | 2 | 0.0000 | 0.0000 | 0.0000 | 1.0000 | 0.1548 | 0.3448 |
| conditioned | 2 | 0.0000 | 0.0000 | 0.0000 | 1.0000 | 0.1548 | 0.3448 |

Run duration: 599 ms. Read-only: the store was opened with `readonly: true`.
