# Run 1, judged independently (2026-12-17)

**Run.** Kiln side, run 1 of 3 kept: claude-sonnet-5-5 at medium effort, engine `b1d63f9`. `done` passed. It cost $1.169 over 74 turns and 461 s. The game is in `game/`, the agent's log in `log-1.jsonl.gz`, and `done`'s output in `done.txt`. The agent also wrote a few scene files beside `game/`. They are kept as it left them.

**Judge.** A separate subagent judged the run. It did not build the game and did not take `game/PROOF.md` on trust. For each check it read the scenes, ran `check`, `test` and `run` with the recorded inputs, and measured positions over ticks. It also took pictures of the screen (`shots/`) and looked at them.

**Overall.** 8 checks pass, 3 pass in part, and 1 spec item is not met. The game behaves as the spec asks, but its own expects are thin, so `tests/standardagent.test.ts` holds what they miss.

| Check | Verdict | Evidence |
|---|---|---|
| A | pass | Each level is won: level 1 at tick 346, level 2 at 777, level 3 at 350. In level 3 the gem count goes 8 → 12. |
| B | part | One command plays it through, but with five input files: `game.input`, then one per level by `--follow`, not one recording. The end screen shows Gems 12 and Lives 3 (`shots/win.png`). `win.kiln` sets `tally gem n=12` itself, so the expect would pass without carry-over. |
| C | part | With 3 of 4 gems the hero stops against the solid door (z −29.2..−26.8) and nothing loads. The game's expect would also pass if the hero stood still. |
| D | pass | After a fall at tick 400, lives are 2, gems 0 and the hero is back at the start. Gem g1 is gone at tick 100 and back in its place at tick 200. |
| E | pass | Without the crate the hero never reaches the ledge top (jump ≈ 1.35, ledge 2). The crate is a rapier body. It was pushed from z −22.5 to −25.0, and pushed sideways it slid and fell. |
| F | pass | The warden goes (12.1, 1.1) → (7.1, 5.93) → (5.1, 5.77) → (5.1, 3.27), around the wall (x 6..7, z 1..6) through the gap. It catches the hero: lives 3 → 2. Its speed is 2.5, the hero's 5. |
| G | part | `--follow` reaches game over, and Enter gives a new level 1 with the same hash as a clean start (f664b314). The folder's own test stops at the load and checks neither. |
| H | pass | `hero.glb` has 1 skin and the clips idle, run and jump. The clip goes idle → run → idle → jump with the input. The pictures show the skinned model, not a box (`shots/l1_left_t45.png`). |
| I | pass | `check --edition standard`: 0 warnings, 0 errors. It uses glb, clip, rapier, nav and light. |
| J | pass | `profile`: level 1 0.044, level 2 0.192, level 3 0.068 ms per tick. The limit is 2. |
| K | pass | Every file is in `game/`, and the folder test passes, 12 of 12. |

Also measured:
- **Level 2 lift.** It moves z −21 ↔ −12.5 at 2 units a second and carries the idle hero from z −7.25 to −18.35. The gap is 11 units, against a jump of about 3 (`shots/l2_lift_t400.png`).
- **Level 3 light.** It is a dusk sky with four orange lights (`shots/l3_t200.png`).
- **Not met: spec item 3.** Level 3 is a closed floor with no pit, so nothing can be fallen from there. No check letter covers this.

What the tests now hold (`tests/standardagent.test.ts`, "standard agent run 1"):
- The hero is `hero.glb` in every level.
- Level 2 has a lift with `pace` travelling at least 4, and a rigid crate. Level 3 has an enemy with `nav`.
- `level2.input` wins level 2. Without the crate it does not, and without the lift it ends at game over.
- `level1.lose.input` ends at game over. `level1.closed.input` loads nothing.

Each of these fails if that part is taken out of a copy of the level.

## The spec's checks, measured (2026-12-17, ⑥-5)

`proof/standard-agent/judge.ts` measures B, C, D, G and spec item 3 (P) from runs of the game, not from its expects. Each run gets a `judge.json` that names its hero, counters and inputs (`run1/judge.json`, written by the judge). `node proof/standard-agent/judge.ts proof/standard-agent/run1` gives:

| Check | Verdict | Measured |
|---|---|---|
| B | **fail** | `test game.kiln --follow` goes title, levels 1 to 3, end screen, with 12 gems and no life lost. But `win.kiln` played alone also shows 12: it writes `tally gem n=12` and does not carry the count. It is played with 5 input files, one per scene, not one recording, and B now fails on that too. |
| C | pass | With 3 gems the hero touches the exit and its gate at tick 340, and nothing loads. |
| D | pass | The fall comes at tick 177, after a gem was taken. Lives are 2 and gems 0, the hero is at the start, and 14 of 14 placed entities are back. |
| G | pass | `gameover.kiln` loads `level1.kiln` with 3 lives and 0 gems. |
| P, levels 1 and 2 | pass | The hero is put over a gap inside the level. It falls, loses 1 life and is back at the start. |
| P, level 3 | **fail** | There is no empty space inside the footprint (x 0..15, z 0..9), so nothing can be fallen from. |

Run 1 failing B and P is the expected result: the spec asks for them and the game's own expects did not hold them. `tests/standardagent.test.ts` keeps this verdict. It also checks that each check can flip. On a copy, a carried end count, the five inputs joined into one recording, and a hole in level 3 make B and P pass; the carried count alone, with the five inputs, still fails B. Taking out the hero's walk to the door, the reset of gems, or the load of level 1 makes C, D and G fail.

**One recorded input (2026-12-17, user's decision: B is not lowered).** An input file can now hold a whole game: `scene NAME.kiln` lines split it, and `test --follow` plays each part in the scene the game loads (E K137 when a part's scene is not the one loaded, or parts are left over). The player records across loads in this form. `judge.ts` fails B unless the B input is such a recording (or no later scene has a `NAME.input` that `--follow` would take).

Not done:
- No person has looked at the screen.
