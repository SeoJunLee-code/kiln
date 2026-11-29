# Baseline again after `solve` reads the level: engine `5ea82de`

A development measurement, as [`BASELINE.md`](BASELINE.md) is, and **not counted** for the
same reason. It asks one thing: did the `solve` and `--follow` changes of 2026-11-29
(`docs/SOLVE-2026-11-29.md`, first and second pass) change what an agent pays? Nobody has
judged these six games on a screen.

## Conditions

As `BASELINE.md`, word for word, with these differences:

| | |
|---|---|
| Date | 2026-11-29, 04:42 to 05:23 UTC, one run after another: H3 three times, then H1 three times |
| Engine | `git archive 5ea82de`, `proof/` moved out, `npm ci --prefix backends/rapier` |
| The machine | not quiet: another session built and tested the engine during the series, so the times are rough. Tokens and price do not depend on that |

All six ended by themselves and pass their own `test` and `check` when run again. Cost of
the six: $4.47.

## The runs

| Run | Time | Turns | Price | Failed calls | `solve` calls, time in them |
|---|---|---|---|---|---|
| H3 kiln-1 | 3:26 | 38 | $0.564 | 1 | 1, under 1 s |
| H3 kiln-2 | 4:06 | 60 | $0.653 | 1 | 0 |
| H3 kiln-3 | 4:30 | 42 | $0.531 | 4 | 1, 61 s |
| H1 kiln-1 | 5:59 | 33 | $0.831 | 2 | 0 |
| H1 kiln-2 | 15:22 | 53 | $1.020 | 4 | 4, 469 s |
| H1 kiln-3 | 6:11 | 45 | $0.873 | 4 | 0 |

## Against `5b3dbec`

Medians of three, with the range.

| | `5b3dbec` | `5ea82de` | |
|---|---|---|---|
| H3 price | $0.727 (0.478–0.811) | $0.564 (0.531–0.653) | −22%, ranges overlap |
| H3 turns | 59 (44–71) | 42 (38–60) | ranges overlap |
| H3 time | 5:14 (3:07–5:41) | 4:06 (3:26–4:30) | ranges overlap |
| H1 price | $0.852 (0.838–0.893) | $0.873 (0.831–1.020) | ranges overlap |
| H1 turns | 46 (41–49) | 45 (33–53) | ranges overlap |
| H1 time | 6:03 (5:49–6:24) | 6:11 (5:59–15:22) | ranges overlap |

## What this does and does not show

- **No effect on price can be claimed.** Every range overlaps the one before. The H3 median
  is lower and its highest run is below the earlier median, which is what a real effect
  would look like with three runs, and also what chance looks like.
- **`E K132` is gone.** All three H3 runs before got it once from following win > menu >
  level 1; none of the six did now, and the three H3 runs got the `round ...` line instead.
  That is the one change that can be read off the logs.
- **`solve` still loses time, on two things it cannot do.**
  - H3 kiln-3 called `solve` with `step: 10` on a rolled-ball level and it gave up after 60 s.
    Without `step` the same level is solved in 308 states: a given `--step` turns off the
    20, 10, 5 order, and at 10 the search does not get away from the start. The failure line
    itself suggests `--step`. Kept as `harness/solve-step10.kiln` next to the logs. Not fixed.
  - H1 kiln-2 called `solve` four times on its gravity-flip level (gravity is turned by a
    script) with budgets up to 200 s: 469 s inside `solve`, more than half of that run's
    time, and no answer. It cost time, hardly money ($1.02 against $0.83 and $0.87).
- The second point is the larger finding: on a game whose rule lives in a script, an agent
  that trusts `solve` waits for it. Nothing in this measurement says how often.
- Three runs per spec, the same day as the baseline.

Kept next to the repository: `_archive/kiln-compare/remeasure-5ea82de/` (the six games, the
logs, the runner scripts).
