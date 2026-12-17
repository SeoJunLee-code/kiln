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

Not done:
- Stronger checks the judge proposed are left for the spec: one recording for the whole run (B), the hero touching the shut door (C), the gems back after a fall (D), and lives 3 and gems 0 after a restart (G).
- No person has looked at the screen.
