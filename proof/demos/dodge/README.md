# Dodge the Creeps, rebuilt in Kiln Lite

A rebuild of Godot's "Dodge the Creeps" demo (`2d/dodge_the_creeps` in
godot-demo-projects, the finished game of Godot's "Your first 2D game" tutorial) as a Kiln
Lite game. Nothing was copied from it: every scene, script, picture and sound here is new.

## The game

Seen from above. Press Start (a click, a tap, Enter or Space: the button has the focus). After
"Get Ready" and two seconds, a creep comes in every half second from a random point on the edge
of the screen, heading inwards within 45 degrees of straight in at a random speed, playing one of
three animations picked at random. The player moves in eight directions (arrow keys) and is held inside
the screen. The score goes up by one each second. The first creep that touches the player stops
the music and ends the game ("Game Over", the score, and Start to play again). The demo has no
win, so this rebuild uses the goal that `docs/DEMOS.md` suggests: survive 20 seconds of creeps
("You survived!").

| File | What it is |
|---|---|
| `title.kiln` | the title and the Start button (it has the focus: Enter or Space) |
| `play.kiln` | the game: screen, player, score, "Get Ready", the 22-second goal timer |
| `rules.ts` | creeps (`w.spawn`, `w.rand`, an animation each), freeing creeps that left, a point a second, the player held inside the screen |
| `over.kiln`, `win.kiln` | "Game Over" or "You survived!", the score (`keep tally`), Start to play again |
| `*.input` | inputs that win each scene; `play.input` was found by `solve --step 20`; `title.space.input` starts with Space |
| `art.ts` | writes `player.svg`, `fly.svg`, `swim.svg`, `walk.svg`, `trail.svg`, `gameover.wav`, `music.wav` |

## How it maps to the Godot demo

The 480 x 720 pixel view is 12 x 18 units (40 pixels a unit); speeds are scaled the same way:
the player 400 px/s = 10 units/s (`ctrl 10`), creeps 150 to 250 px/s = 3.75 to 6.25 units/s.

| Godot | Here |
|---|---|
| `MobTimer`, `Path2D` and a random angle (`main.gd`) | the spawner in `rules.ts` |
| `ScoreTimer` | a `point` event a second from `rules.ts`, counted by a `tally` |
| `StartTimer` and "Get Ready" | a `timer 2` on the message |
| `CapsuleShape2D` on the player and on each creep | circles (`round` in square boxes, 1.2 and 1.4): see below |
| a creep turned to the way it flies | `rot`, set once when it is made |
| the player's clips `walk` and `up`, mirrored by `flip_h` and turned over by `flip_v` | `anim ... clips=idle:2,run:0-1,up:2-3,down:4-5`: the state picks the clip, the engine mirrors the sheet going left, and `down` is drawn turned over in the sheet |
| a creep's clip, `fly`, `swim` or `walk`, picked at random (`mob.gd`) | three sheets of two frames, `fly.svg`, `swim.svg`, `walk.svg`; `rules.ts` gives a creep one at random, with `anim 2` |
| the trail: fading, shrinking copies of the player's picture | `particles ... speed=0 grow=0.3 image=trail.svg` |
| `$Music.stop()` and the death sound on a hit | `sound ... tracks=hit:-` and `hit:gameover.wav` |
| the HUD: the score, a message label that wraps in large type, the Start button with Enter and Space | pinned labels, `font 1` and `wrap 8` on the message, a `button` with `focus` |

## Simplified or left out

- **Capsules**: Kiln has them since 2026-12-16 (`round` on a box that is not square, turned by
  `rot`), and the rebuild tried them: a capsule standing up for the player (1 x 1.2) and one on
  its side for each creep (1.4 x 1), each inside the circle used before. `solve` then needs
  59,172 states instead of 47,410 and each state costs more (turned capsules): 123 s against
  49 s on the reference container, and 270 s of the test's 300 s guard under a full `npm test`.
  This scene is also the benchmark of the solve speed goal (`bench/solvecost.ts`), so the
  rebuild keeps circles. A creep's picture still turns with it.
- **A creep's clip as a named clip**: one sheet with the clips `fly`, `swim` and `walk` and
  `play=` set at random works, but each creep then steps its clip every tick of every state
  the search tries (the whole search took 62 s instead of 45 s); three sheets of two frames
  without clips look the same and cost less. The player's clips are named (`run`, `up`, `down`).
- **A creep that goes left** is turned half round less than its heading: the engine mirrors the
  sheet of an entity that goes left, and a creep's picture is the same above and below its
  middle, so mirrored it is the picture turned half round.

- **Starting again** goes through the Game Over scene's Start button instead of returning to
  the title in the same scene, where Godot leaves the old creeps flying until the next game.
  Kiln could do it in one scene with a script; the rebuild keeps the scenes apart.
- **Game Over, then the title**: Godot shows "Game Over" for two seconds, then "Dodge the
  Creeps!" again before the Start button. Here the Game Over scene shows "Game Over" and Start.
- **`#creep` at load**: an expect or trigger must name a tag that exists when the scene loads,
  so `play.kiln` has one creep (`creep0`) waiting off screen, freed by `rules.ts` on the
  first tick.
- **The player's clips run off the clock**: `rules.ts` sets the player's `anim.from` to 0 each
  tick, so a clip does not start again from its first frame when it is picked. Otherwise each
  state the search reaches is told apart by when its clip began, and 20-tick holds no longer
  reach the goal within 80,000 states.
- **`solve`** wins `play.kiln` only with `--step 20` (47,410 states, the same answer as before
  these parts; 45 s on the reference container, 33 s before them: the clips and the animated
  creeps cost about a third more a state). With the default 5-tick holds it gives up: the goal is a
  timer event, which no distance pulls toward, so the search goes breadth first and 5-tick holds
  make too many distinct states per level of depth to reach tick 1320.

## Licence

All files here are new, made for this repository, and under the repository's licence. The
pictures and sounds are generated by `art.ts` (`node proof/demos/dodge/art.ts` writes them
again, the same bytes each time).

## Check it

```
node src/cli.ts check proof/demos/dodge --edition lite
node src/cli.ts test proof/demos/dodge
node src/cli.ts solve proof/demos/dodge/play.kiln --step 20 --max-states 80000
node src/cli.ts done proof/demos/dodge
node src/cli.ts play proof/demos/dodge/title.kiln
```
