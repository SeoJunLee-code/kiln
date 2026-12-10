# Adjudication: S2 (lap race)

## S2-1

Adjudicated 2026-12-10 by an independent agent that did not build the games or write either judge's checks. Evidence
comes only from the screen: pictures made with `node src/cli.ts look proof/compare/runs-2026-12-03/S2-1/game/race.kiln
--input FILE --tick N --size 960x540`, and pixel measurements of those pictures by small scripts (frame-to-frame
difference, count of the other car's blue pixels, HUD read from crops). No game source (`*.ts`, `*.kiln`), no
`proof/prove/checks/` file and not `src/prove.ts` was opened. All ticks below are race-scene ticks (60 per second; the
HUD clock reads 0.0 until `Go` at tick 180).

Pictures are in `/tmp/claude-0/s/532933126950/scratchpad/adj/` (abbreviated `adj/` below), plus the two driver runs
for row 16 in `/tmp/claude-0/s/532933126950/scratchpad/drv2/` and `.../drv3/` (abbreviated `drv2/`, `drv3/`). `look`
draws this game 620x540.

What the screen shows, for reading B's colours: the walls are brown, the rough ground between road and wall is the green
strip, the road is grey, the ramp just after the start line is an orange-gold slab (the countdown digits float over it),
and the cones are orange. The player's car is red, the computer's car blue.

| Game | Row | Judge A | Judge B | Ruling | Decisive evidence |
|---|---|---|---|---|---|
| S2-1 | 2 | pass | fail | **A** | `adj/sheet_r2.png` (B's own row-2 input, Up held from tick 0): `3` at 30, `2` at 90, `1` at 150/170, `Go` at 180. Frame differences over ticks 1-179: zero changed pixels except the digit swaps (a 10x14 px box at x 305, y 127). The first frame with any other change is tick 180, the frame `Go` appears (HUD 1 km/h). Both cars stand still until then. |
| S2-1 | 7 | pass | fail | **A** | `adj/strip_r7_side.png` (own play `0 up down / 200 right down / 225 right up`): at 88-90 km/h the car runs diagonally into the right wall (ticks 270-290), at tick 300 it is turned along the wall at 40 km/h, still on the track side, and drives on along it (40-50 km/h to tick 360). `adj/strip_r7_headon.png` (own play, Up only): head-on into the end wall, 90 -> 39 km/h at tick ~355, held against the wall to tick 457, turned aside by ~90 degrees at tick 459, and drives on (19 -> 31 km/h by 475; 90 km/h by 540 in `adj/sheet_up.png`). |
| S2-1 | 8 | pass | fail | **A** | `adj/strip_r7_side.png` and `adj/sheet_side.png` (same own play): on the green strip beside the wall, Up held, the HUD stays at 40 km/h for ticks 300-350 (0.8 s), against 90 km/h on the road at ticks 260-290; `adj/sheet_up.png` again shows 39-40 km/h whenever the car is on the strip. 40/90 is under half. |
| S2-1 | 12 | pass | fail | **A** | Own play with no key held (the player stays on the grid, right behind the start line and ramp): the blue car is on screen at ticks 180-320, 1000-1100, 1760-1880, 2540-2640, 3300-3400, 4060-4160, 4820-4940, 5600-5700 (every ~760 ticks = 12.7 s; `adj/idle/i*.png`, blue-pixel count). `adj/sheet_idle_ramp.png` and `adj/sheet_r12_lap2.png`: each time it goes up the ramp slab (ticks 260, 1040, 3340) and on beyond it. `adj/sheet_ramp.png`: it clears the dark gap after the ramp beside the player. `adj/strip_r12_B.png`: in B's own play the "parked" car is not parked: Down is held from tick 1686 and the car moves at 30 km/h through different parts of the track for the whole 79 s. |
| S2-1 | 16 | pass | fail | **A** | Own play `adj/finish.txt` (made on the first attempt by a small script that renders a frame every 10 ticks and steers toward the blue car when it is in view, else toward the middle of the visible road; Up held; one back-off from a wall). HUD crops `drv2/f02000.png` -> `drv2/f02200.png`: `Lap 1/3` at 30.3 s, `Lap 2/3` at 33.6 s. `adj/strip_r16_finish.png`: at tick 3525 the car crosses the line on `Lap 3/3` at 55.7; from tick 3530 the panel shows `Finished`, `2nd`, `Total 55.7`, `Lap 1 31.3`, `Lap 2 12.4`, `Lap 3 12.0`, `Press Enter` (31.3 + 12.4 + 12.0 = 55.7). Enter at tick 3700 loads `title.kiln` at tick 3701 (`Lap Race`, `Press Enter`, `adj/title_t10.png`). |

## Row 2: countdown, no car moves before `Go`

`3`, `2`, `1`, `Go` are drawn on the slab ahead of both cars in the 3D scene, behind the player's car from the camera.
With Up held from the first race tick, the picture does not change at all from tick 1 to tick 179 apart from the digit
itself: the frame difference is 0 pixels between every pair of sampled ticks (1, 10, 30, 60, 90, 120, 150, 170,
174-179) except 58-68 pixels inside the digit box when the digit changes. At tick 180 `Go` appears and in the same frame
the HUD shows 1 km/h; by tick 230 the car is at 59 km/h. Judge B's evidence segment ends at tick 180, the `Go` frame.
Its "61 drawn things moved", with displacements of about 100,000 px, are not on screen: nothing on screen moved before
`Go`. Ruling: A.

## Row 7: drive into a wall at speed

Two own plays. Hitting the side wall at an angle at 88-90 km/h, the car is slowed to 40 km/h and turned to run along
the wall (between ticks 290 and 300), stays on the road side, and drives on. Hitting the end wall head-on with Up held,
it drops to 39 km/h and is held against the wall for about 1.7 s, then is turned aside by about 90 degrees in one step
(tick 458 -> 459) and drives on, back up to 90 km/h. It never went into or through the wall. A person sees the car
slowed and deflected each time; the head-on case is a short pin before the deflection, not a stuck car (the spec
allows that: "never gets stuck in one for good"). Judge B's "wall" is named by the green strip's colour, which on
screen is the rough ground, not a wall: what it measured as "met the wall at 18.3 units/s, fell to 8.0, not turned
aside" is the speed drop of a car going from road onto rough ground, which does not turn a car. Ruling: A.

## Row 8: ground beside the road

The rough ground is the green strip between road and wall. Driving along it with Up held, the speed readout stays at
40 km/h (and 39-40 km/h every other time the car is on it in the straight Up-only play), against 90 km/h on the road.
Judge B looked for "ground beside the road" by an orange colour, which on screen belongs to the ramp slab and the cones,
not to the strip; it never put the car on what it was looking for, so its "longest run 0.0 s" says nothing about the
game. Ruling: A.

## Row 12: watch the other car for a lap

Parked on the grid (no key at all), the blue car passes in view every 12.7 s for the whole 100 s, goes up the ramp slab
just after the line each time, and drives on beyond it; seen from behind with the player alongside, it clears the gap
after the ramp and lands on the road. It needs no help. Judge B's evidence is not a parked watch: its input holds Down
from tick 1686 to the end, so its car reverses at 30 km/h round the track, and the place it watched from kept changing.
Ruling: A.

## Row 16: finish three laps

The game can be finished, and without special skill. My first and only attempt, a crude picture-driven script (Up held,
steer toward the computer's car when it is visible, otherwise toward the middle of the grey road, back off when the
picture stops changing), finished: lap 1 took 31.3 s (it included a drop into the gap and some wall bounces), laps 2
and 3 took 12.4 s and 12.0 s, about the computer car's own lap of 12.7 s. The panel reads `Finished`, `2nd`,
`Total 55.7` and the three lap times, which add up to the total, and the total matches the race clock at the line
(55.7). `2nd` matches what happened: the computer car laps every ~12.7 s and was ahead all race. Enter on the panel
loads the title scene, which shows `Lap Race` and `Press Enter`. Judge A also reports two finishes (Totals 131.7 and
73.3, each adding up). Judge B's driver reached `Lap 2/3` and then wandered in wall bounces until its time limit
(113 s; its own first lap was 26.6 s); in its play the camera twice points at open sky (ticks 2250 and
6300 in `adj/sheet_r16b.png`) and the car turns back and forth along walls. That is a failure of B's driving, not a
property of the game: the spec's bar is a race a person can finish within ten tries. Ruling: A.

## Note outside the five rows

In judge B's row-12 play, the car reverses (Down held) from tick 1686 and the HUD changes from `Lap 1/3` (tick 2000) to
`Lap 2/3` (tick 3000). I did not check whether a full backwards lap was driven or whether that counted wrongly; it may
bear on row 14 (crossing the line backwards must not count), which is not disputed here.
