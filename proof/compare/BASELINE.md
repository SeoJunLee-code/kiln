# Baseline 0: H3 and H1 again on Kiln, engine `5b3dbec`

A development measurement. **It does not count towards winning or losing**: H1 and H3 have
been seen by the engine since they were first run. It is the figure later changes are
compared with. Nobody has judged these six games on a screen.

## Conditions

| | |
|---|---|
| Date | 2026-11-29, 01:59 to 02:32 UTC, one run after another: H3 three times, then H1 three times |
| Engine | `git archive 5b3dbec`, `proof/` moved out, `npm ci --prefix backends/rapier` |
| Agent | Claude Code 2.1.330 headless, `claude-sonnet-5-5`, effort medium |
| Command, prompts, ceilings | those of [`README.md`](README.md) and of the 2026-11-27/28 series, word for word; $8 and 3,600 s per run. No run reached either |
| Compared with | the three Kiln runs of [`RESULT-H3.md`](RESULT-H3.md) and of [`RESULT-H1.md`](RESULT-H1.md) (engine `1f50d8d`). Their logs were read again with the same script |
| Not counted | one start-up check before the series ($0.04): same tools, MCP server connected, English answer |

All six ended by themselves. All six pass their own `test` and `check` when run again
afterwards. The tests are the agent's own, so this is no evidence that a game is right.
Cost of the six: $4.60.

## The runs

Time is the program's own running time / waiting for the model.

| Run | Time | Turns | Tokens written / read | Price | Failed calls | `apply` among `kiln` calls |
|---|---|---|---|---|---|---|
| H3 kiln-1 | 5:41 / 4:07 | 59 | 35,062 / 1,101,001 | $0.727 | 5 | 11 of 55 (20%) |
| H3 kiln-2 | 3:07 / 2:46 | 44 | 24,431 / 444,671 | $0.478 | 2 | 10 of 40 (25%) |
| H3 kiln-3 | 5:14 / 4:20 | 71 | 35,951 / 1,684,756 | $0.811 | 7 | 14 of 60 (23%) |
| H1 kiln-1 | 6:03 / 5:43 | 41 | 46,205 / 966,675 | $0.852 | 1 | 13 of 31 (42%) |
| H1 kiln-2 | 6:24 / 5:53 | 46 | 46,690 / 1,277,785 | $0.893 | 1 | 16 of 42 (38%) |
| H1 kiln-3 | 5:49 / 5:31 | 49 | 45,448 / 904,449 | $0.838 | 7 | 9 of 34 (26%) |

## Against the earlier engine

Medians of three, with the range.

| | `1f50d8d` | `5b3dbec` | Median |
|---|---|---|---|
| H3 price | $1.136 (1.133–1.761) | $0.727 (0.478–0.811) | −36%, ranges apart |
| H3 turns | 118 (109–165) | 59 (44–71) | −50%, ranges apart |
| H3 time | 10:47 (7:45–12:05) | 5:14 (3:07–5:41) | ranges apart |
| H1 price | $1.172 (0.936–1.191) | $0.852 (0.838–0.893) | −27%, ranges apart |
| H1 turns | 90 (84–107) | 46 (41–49) | −49%, ranges apart |
| H1 time | 9:43 (6:22–9:58) | 6:03 (5:49–6:24) | ranges overlap |

## Game bytes

Counted as in `PRETEST-RESULT.ko.md`: scripts are the `.ts` files without probe files, game
text is `.kiln` + `.ts` + `.input`.

| Run | Scripts, before → now | Game text, before → now |
|---|---|---|
| H3 kiln-1 | 8,677 → 0 | 16,480 → 9,819 |
| H3 kiln-2 | 8,352 → 0 | 19,460 → 9,640 |
| H3 kiln-3 | 7,083 → 0 | 17,505 → 8,742 |
| H1 kiln-1 | 7,639 → 7,539 | 16,844 → 14,234 |
| H1 kiln-2 | 9,363 → 5,103 | 16,704 → 13,079 |
| H1 kiln-3 | 6,525 → 7,460 | 13,935 → 15,049 |

The runs of one number are not pairs; the arrow only puts them side by side.

- H3: none of the three games has a script. All three use `timer`, `when` and `reset:`.
  Median game text is 45% smaller. The pre-test expected 26% plus the timer and restart part.
- H1: none uses the rules part, and the script sizes overlap.

## What this does and does not show

- `apply` was used in all six runs, 20% to 42% of the `kiln` calls.
- Turns are about half of before. The failure test of `apply` asked for 25% or more.
  **The drop cannot be given to `apply` alone**: between the two engines lie the script
  reload fix (the earlier runs were heavily exposed to the fault), `apply`, the rules part,
  3D text and the Enter key, new warnings and changed guide text.
- The runs are two days apart, so a change on the provider's side is not ruled out.
- Three runs per spec.
- Cheaper is not better until the screen checks say the games pass.

## Seen in the logs (not a verdict)

- All three H3 runs got `E K132` (the game goes round for ever) once, from following the
  scenes from the win screen back to the first level.
- H1 kiln-3 got the same `E K101 duplicate component 'pos'` from `look` five times.

Kept next to the repository: `_archive/kiln-compare/baseline-5b3dbec/` (the six games, the
logs, the runner scripts). The logs hold paths of the machine and are not in the repository.
