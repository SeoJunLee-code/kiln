# H1, H2 and H3 again after the cost work: engine `b7e644a`

A development measurement, as [`BASELINE.md`](BASELINE.md) and [`REMEASURE.md`](REMEASURE.md)
are, and **not counted** for the same reason: the engine has seen these three specs. It asks
whether the changes of 2026-12-01 ([`docs/COST-2026-12-01.ko.md`](../../docs/COST-2026-12-01.ko.md):
session memory, `look` in steps, `done`, `map`, `apply solve`, `guide recipes`, script
preflight) changed what an agent pays. Nobody has judged these games on a screen.

## Conditions

As `BASELINE.md`, with these differences:

| | |
|---|---|
| Date | 2026-12-02, 07:50 to 08:27 UTC, one run after another: H3, H1, H2, three each |
| Engine | `git archive b7e644a` (main after PR #16), `proof/` removed, `npm ci --prefix backends/rapier` |
| Agent | Claude Code 2.1.334 headless (2.1.330 before), `claude-sonnet-5-5`, effort medium |
| Machine | a Linux cloud container, not the Windows desktop of the earlier series. Nothing else ran in it |
| Runner | [`scripts/agentrun.ts`](../../scripts/agentrun.ts) with one contract per spec: the command, prompts, folders and ceilings ($8, 3,600 s) of [`README.md`](README.md), word for word. Each run ends with the engine's `done` on the game |
| **Tool clock** | the container sets `MCP_TOOL_TIMEOUT=60000` and the agents inherited it: a `kiln` call longer than 60 s was cut off by the agent's side. The earlier series had no such limit (one H1 run spent 469 s in `solve`). It cut off one call in nine runs (H3 run 3) |
| Price | the log's own figure. It works out to $2 per million new input tokens, $4 for tokens written to the cache, $0.10 for cache reads and $10 for output, the structure `PLAN-NEXT.ko.md` used for the earlier runs |

All nine ended by themselves and all nine pass `done` (the agent's own tests, the edition
check and the expects; no screen). Cost of the nine: $5.01, and one start-up check ($0.01).

## The runs

| Run | Time | Turns | Output tokens | Price | Failed calls |
|---|---|---|---|---|---|
| H3 1 | 1:53 | 27 | 14,238 | $0.314 | 4 |
| H3 2 | 1:30 | 23 | 9,938 | $0.217 | 3 |
| H3 3 | 2:58 | 23 | 9,246 | $0.203 | 5 |
| H1 1 | 7:45 | 68 | 53,513 | $1.104 | 15 |
| H1 2 | 6:23 | 62 | 45,133 | $0.914 | 6 |
| H1 3 | 6:08 | 45 | 38,598 | $0.729 | 6 |
| H2 1 | 2:38 | 40 | 19,565 | $0.416 | 2 |
| H2 2 | 3:50 | 46 | 29,538 | $0.572 | 3 |
| H2 3 | 3:31 | 43 | 28,047 | $0.539 | 7 |

## Against the last measurement of each spec

Medians of three, with the range. H1 and H3 against `REMEASURE.md` (`5ea82de`); H2 was run only
once before, on `1f50d8d` ([`RESULT-H2.md`](RESULT-H2.md)), before every change since 11-28.

| | before | `b7e644a` | |
|---|---|---|---|
| H3 price | $0.564 (0.531–0.653) | $0.217 (0.203–0.314) | −62%, ranges apart |
| H3 turns | 42 (38–60) | 23 (23–27) | ranges apart |
| H3 time | 4:06 (3:26–4:30) | 1:53 (1:30–2:58) | ranges apart |
| H1 price | $0.873 (0.831–1.020) | $0.914 (0.729–1.104) | ranges overlap |
| H1 turns | 45 (33–53) | 62 (45–68) | ranges overlap |
| H1 time | 6:11 (5:59–15:22) | 6:23 (6:08–7:45) | ranges overlap |
| H2 price | $0.466 (0.424–0.660) | $0.539 (0.416–0.572) | ranges overlap |
| H2 turns | 65 (63–81) | 43 (40–46) | ranges apart |
| H2 time | 3:05 (2:30–4:11) | 3:31 (2:38–3:50) | ranges overlap |

## What this does and does not show

- **H3 is cheaper by more than chance explains, and most of it is one recipe.** All three H3
  runs read `guide recipes/roll3d`. That example was written on 2026-11-28, after the first H3
  series: a ball rolled by the keys, a ramp, three lives, a timer, a score. It is nearly the
  game H3 asks for. The drop measures what a worked example of the very game is worth, not
  what the cost work is worth on a new spec. The held-out specs (`sealed/`) are where that
  can be measured.
- **H1 and H2 cost what they did.** H2 takes fewer turns (43 against 65) but the price did not
  move (why was not read off the logs; the earlier H2 logs are not in this container).
- **About half of every run's price is the agent's own output** (45–53%: tokens it writes,
  files and thinking). The answers of the `kiln` tool are a small part: in H1 run 1, all eight
  `guide` answers together are about $0.035 over the whole run, every other tool less. What
  makes a run expensive is writing the same thing again.
- **What the agents used**: `done` in eight of nine runs (the runner calls it after every run
  anyway); `guide recipes` in all six H1 and H3 runs, none of H2 (which starts from a game);
  `apply solve=true` two or three times in each H3 run, once in H1, never in H2; `map` in five
  of nine; `guide` 7–10 calls in H1 and H3 (nearly every topic), 3–5 in H2; `look` 0–5 calls,
  at the default low detail except H1 run 1 (`full` three times) and H1 run 3 (once); `cmd=more`
  never.
- **The engine made agents pay for three faults**, now fixed on the branch of this file (not
  in `b7e644a`):
  1. **`apply` paths.** With `file=game/main.kiln` an agent writes `path: game/main.kiln`, and
     `apply` put it in `game/game/main.kiln` (paths were from the game folder). Without `file`
     the same words meant `game/main.kiln`. All nine runs met it: errors like `cannot edit
     'game/win.kiln': no such file` or files left in `game/game/`. H1 run 1 rewrote its scene
     eight times into `game/game/` while `check` kept reading the old one and failing the same
     way: 12 of its 15 failed calls. Now a path that starts with the game folder as named
     from where the command runs is that file.
  2. **A warning hidden beside its error.** In the same run the session memory folded the
     `K128` warnings on `rules.ts` ("reported before") under every answer that failed at
     `rules.ts:36`. Now a warning about a file that an error of the same answer names is said
     again.
  3. **`apply solve=true` and the clock.** Each scene had 30 s of its own, so two scenes ran past
     the 60 s tool clock (H3 run 3, the cut-off call). Now the scenes share one budget, 40 s by
     default, and the ones left are said as skipped. And `done` or `check` on a folder with no
     scenes names the folder inside it that has them (H1 run 2 called `done` from the run
     folder).
- Three runs per spec, one model, one machine, other conditions than the earlier series (see
  above).

## H1 again with the three faults fixed: engine `6681405`

The same contract on the branch of this file at `6681405`, right after the nine (08:29 to
08:56 UTC, same container, same inherited 60 s tool clock). $2.99 for the three.

| Run | Time | Turns | Output tokens | Price | Failed calls |
|---|---|---|---|---|---|
| H1 1 | 10:50 | 86 | 64,720 | $1.378 | 7 |
| H1 2 | 9:22 | 51 | 50,859 | $0.980 | 5 |
| H1 3 | 6:10 | 37 | 33,736 | $0.631 | 4 |

- **The faults are gone from the logs; the price is not lower.** No file went to `game/game/`
  and no edit missed its file. Failed calls 7, 5, 4 against 15, 6, 6. Median price $0.980
  (0.631–1.378) against $0.914 (0.729–1.104): the ranges overlap, and the spread inside each
  three (more than 2x) is larger than any difference between them. Run 1 spent its turns on 18
  `run` calls and 18 `Edit`s tuning its game, nothing the engine refused.
- **Every one of the three lost 60 s to `solve`**: called without a budget, it searches for its
  default 60 s, and the inherited tool clock is also 60 s, so the agent's side gave up first
  each time. Claude Code's own default clock is much longer and the earlier series never met
  it, so the engine's default was left as it is; `scripts/agentrun.ts` no longer passes the
  shell's `MCP_TOOL_TIMEOUT` to the agent (`--tool-clock` sets one on purpose and the ledger
  line says so).
- H1 run 2 still called `apply` twice without `file` from the run folder before following the
  hint; `apply` now checks the one folder the files went to in that case. Nobody has judged the games on a screen; `done` passing is the agent's own tests.

Kept outside the repository, in the container that ran them: the games, the logs, the
contracts and the scripts that read the logs. The container is not kept.
