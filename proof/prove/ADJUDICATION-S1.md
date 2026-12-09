# Adjudication: S1 (thrust runner), 6 of the 7 disputed screen-check rows (S1-3 row 3 was left out of the list given to the adjudicator; same pattern as the other row 3s, fixed without a ruling)

Adjudicated 2026-12-09 by an independent agent that did not build the games or write either judge's checks.
Evidence comes only from the screen: pictures made with `node src/cli.ts look GAME/SCENE --input FILE --tick N --size 960x540`,
plus pixel measurements of those pictures by small scripts (player box found by its colour, coin count read by comparing
the HUD pixels between frames). No game source (`*.ts`, `*.kiln`) and no `proof/prove/checks/` file was opened.

Pictures are in `/tmp/claude-0/s/438772865670/scratchpad/adj/` (abbreviated `adj/` below). `look` draws these games
620x540, which is the 960x540 browser view scaled by 620/960. So 1 picture px/s = 1.55 view px/s, and 270 picture px/s is
the ~419 px/s both judges quote.

| Game | Row | Judge A | Judge B | Ruling | Decisive evidence |
|---|---|---|---|---|---|
| S1-1 | 3 | fail | pass | **A** | `adj/strip_s11_r3.png`: Space is held from tick 46. Rise speed goes 0 -> 30 -> 60 -> 90 -> 150 -> 210 -> 240 -> 270 picture px/s by tick 62 (0.27 s). It then stays at exactly 270 px/s (9 px every 2 ticks, view ~419 px/s) from tick 62 to tick 116, and the player stops at the ceiling at tick ~118. The speed is constant for 78% of the hold time and 85% of the climb distance. |
| S1-1 | 4 | pass | fail | **A** | `adj/sheet_s11_r4.png` (judge B's own row-4 input, every 240 ticks). `adj/s11r4_t0840.png`: a red bar hanging from the ceiling, a red bar standing on the floor, 2 coins. `adj/s11r4_t3000.png`: an orange floating bar (y 212-269 in every frame from tick 2960 to 3020, so it stands still) and a pink mover. `adj/s11mv_t0560..0640`: the pink bar's y goes 292 -> 253 -> 214 -> 175 -> 137 while it scrolls left. B reported 0 floor bars, 0 ceiling bars and 0 coins, yet its own run ends at `Coins: 5`. |
| S1-1 | 5 | pass | fail | **A** | `adj/sheet_s11_r5.png` (judge B's row-5 input, ticks 286-298). `adj/s11_r5_touch_t0297.png`: the coin overlaps the player and the HUD says `Coins: 0`. `adj/s11_r5_after_t0298.png`: the coin is gone and the HUD says `Coins: 1`, in the same frame. |
| S1-2 | 3 | fail | pass | **A** | `adj/strip_s12_r3.png`: Space is held from tick 46. Rise speed goes 0 -> 30 -> 60 -> 90 -> 150 -> 180 -> 210 -> 240 picture px/s by tick ~67 (0.35 s). It then holds at 240-270 px/s (a steady 252 px/s over 10-tick spans, view ~390 px/s) until the ceiling at tick ~117. The speed is constant for 70% of the hold time and 78% of the climb distance. |
| S1-3 | 4 | pass | fail | **A** | `adj/sheet_s13_r4.png` (judge B's own row-4 input). `adj/s13r4_t2040.png`: an orange bar hanging from the ceiling band (y 141-243, ceiling at y 141) and a coin. `adj/s13r4_t0600.png`: orange bars from the ceiling and from the floor. `adj/s13fl_t0800..0860`: a grey floating block, fixed at y 232-294. `adj/s13mv_t0330..0390`: a red mover whose y goes 273 -> 312 -> 294 -> 255 -> 216 (down, then up). B reported 0 ceiling bars and 0 coins, yet its own run ends at `Coins 6`. |
| S1-3 | 5 | pass | fail | **A** | `adj/sheet_s13_r5.png` and `adj/s13r5b_t0284..0300`: at tick 284, the last tick of B's play, the HUD turns to `Coins 1` while the coin is still drawn partly under the player (192 yellow px). At tick 285 the coin is gone (0 yellow px near the player) and stays gone. The coin disappears one frame (17 ms) after the count rises, which looks simultaneous to a person. B judged only the final frame of its play. |

## Row 3, S1-1: "rises, faster the longer it is held"

Both judges measured the same motion: about 95 px/s at the start, rising to about 419 px/s. They differ only on how to
read the check. The pictures show a short ease-in followed by a flat speed. The player reaches full climb speed 16 ticks
(0.27 s) after Space goes down. For the next ~0.9 s, until it reaches the ceiling, it moves exactly 9 picture px every
2 ticks. `strip_s11_r3.png` shows this as evenly spaced player boxes from tick 62 on. The check says "Hold Space" until
the player "stops at the ceiling", so the hold covers the whole climb. For most of that climb, holding longer does not make
the player faster. A person watching sees a near-instant start and then a steady climb. Judge B's "rises from 95.4 to
419.4 px/s" is a first-sample versus top-speed comparison, and it would pass any climb that ramps up at all. Ruling: A.
Judge B's reading is not absurd: spec rule 2 says only "accelerates upwards", and the ramp is an acceleration. But the
check's own words "faster the longer it is held" are false for about 80% of the hold.

## Row 4, S1-1: bars from floor and ceiling, floating bars, movers, coins

All five kinds are on screen in judge B's own row-4 play: red floor and ceiling bars, orange floating bars that stand
still in the world, pink bars that move up and down, and yellow `o` coins. The run collects five of those coins. Judge B's
"0 floor bars, 0 ceiling bars, 0 coins" contradicts its own final HUD (`Coins: 5`). It is a recognition failure in B,
not a property of the game. Ruling: A.

## Row 5, S1-1: touch a coin

In judge B's own row-5 play, the coin overlaps the player at tick 297. At tick 298 it is gone, and `Coins: 0` becomes
`Coins: 1` in the same frame. B's "nothing beside the player vanished" is contradicted by the frames. Judge A also noted
one early overlap where no coin was collected. I did not reproduce that: no coin touched the player in ticks 36-700 of B's
row-4 play. It does not change the check, which holds on the touch shown. Ruling: A.

## Row 3, S1-2: "rises, faster the longer it is held"

The pattern is the same as in S1-1, with a slightly longer ease-in. Climb speed builds over ~21 ticks (0.35 s), then holds
at a steady ~252 picture px/s (~390 view px/s) for the remaining ~0.85 s to the ceiling (`strip_s12_r3.png`). For most of
the hold the speed does not change. Ruling: A, with the same caveat as for S1-1.

## Row 4, S1-3: bars from floor and ceiling, floating bars, movers, coins

Judge B's own row-4 play shows all five kinds:

- orange bars standing on the floor and hanging from the ceiling band (ticks 600, 1800, 2040, 3720, 3960 and 5076 in the sheet)
- grey floating blocks fixed in the world
- red bars that move down and then up as they approach
- yellow coins

The run ends at `Coins 6`, which contradicts B's "0 ceiling bars, 0 coins". Ruling: A.

## Row 5, S1-3: touch a coin

The count rises at tick 284, the very tick B's play stopped. In that frame the coin is still drawn, partly hidden by the
player. One tick later it is gone for good. A 17 ms lag between the count and the coin vanishing is not visible to a
person, who sees the coin vanish as the count goes up. B judged only the frame where its play ended. Ruling: A.

## Note outside the 7 rows

S1-3 row 3 also has A = fail and B = pass in the result files (A: "steady ~530 px/s after ~0.15 s"; B: "117.6 to 528
px/s"). It was not in the list given for adjudication, so it is not ruled here. Its disagreement has the same shape as
rows 3 of S1-1 and S1-2.
