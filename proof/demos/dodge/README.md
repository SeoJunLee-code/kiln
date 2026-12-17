# Dodge the Creeps, rebuilt in Kiln Lite

A rebuild of Godot's "Dodge the Creeps" demo (`2d/dodge_the_creeps` in
godot-demo-projects, the finished game of Godot's "Your first 2D game" tutorial) as a Kiln
Lite game. Nothing was copied from it: every scene, script, picture and sound here is new.

## The game

Seen from above. Press Start (a click, a tap, Enter or Space: the button has the focus). After
"Get Ready" and two seconds, a creep comes in every half second from a random point on the edge
of the screen, heading inwards within 45 degrees of straight in at a random speed, with one of
three looks picked at random. The player moves in eight directions (arrow keys) and is held inside
the screen. The score goes up by one each second. The first creep that touches the player stops
the music and ends the game ("Game Over", the score, and Start to play again). The demo has no
win, so this rebuild uses the goal that `docs/DEMOS.md` suggests: survive 20 seconds of creeps
("You survived!").

| File | What it is |
|---|---|
| `title.kiln` | the title and the Start button (it has the focus: Enter or Space) |
| `play.kiln` | the game: screen, player, score, "Get Ready", the 22-second goal timer |
| `rules.ts` | creeps (`w.spawn`, `w.rand`, one of three looks), freeing creeps that left, a point a second, the player held inside the screen |
| `over.kiln`, `win.kiln` | "Game Over" or "You survived!", the score (`keep tally`), Start to play again |
| `*.input` | inputs that win each scene; `play.input` was found by `solve --step 20`; `title.space.input` starts with Space |
| `art.ts` | writes `player.svg`, `creep1..3.svg`, `trail.svg`, `gameover.wav`, `music.wav` |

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
| the player's clips `walk` and `up` | one two-frame animation (`anim 2`), mirrored going left: held back, see below |
| a creep's clip, `fly`, `swim` or `walk`, picked at random (`mob.gd`) | one of three still pictures picked at random: held back, see below |
| the trail: fading, shrinking copies of the player's picture | `particles ... speed=0 grow=0.3 image=trail.svg` |
| `$Music.stop()` and the death sound on a hit | `sound ... tracks=hit:-` and `hit:gameover.wav` |
| the HUD: the score, a message label that wraps in large type, the Start button with Enter and Space | pinned labels, `font 1` and `wrap 8` on the message, a `button` with `focus` |

## Held back for the solve benchmark

`play.kiln` is the workload of the solve speed goal (`bench/solvecost.ts`, "dodge solve in
5 s"), so nothing in it may make a state of the search cost more than it did. These parts exist
and were tried here, and are left out of `play.kiln` for that reason alone:

- **Capsules** (`round` on a box that is not square, turned by `rot`): a capsule standing up for
  the player and one on its side for each creep. `solve` then needed 59,172 states instead of
  47,410, and 123 s instead of 49 s. Circles, as before.
- **Named clips**: the player's `run`, `up` and `down` picked by the state, and a creep's `fly`,
  `swim` or `walk` picked at random. Clips are stepped every tick of every state the search
  tries: with them the whole search took 45 to 62 s against 33 s on the same machine. The
  player keeps one two-frame animation, and a creep one of three still pictures, as before.

What runs outside the search's step is kept: the trail of the player's picture (particles are
drawn only), the music stopped on the hit (`tracks=hit:-`), and in the other scenes the Start
button's focus and the large wrapped message. Measured with `node bench/solvecost.ts --plain
--max-states 0`, main and this rebuild alternating, three runs each: main 37.2, 43.4, 39.5 s;
this rebuild 39.1, 40.8, 38.0 s; 47,410 states and the same answer in every run.

## Simplified or left out

- **Starting again** goes through the Game Over scene's Start button instead of returning to
  the title in the same scene, where Godot leaves the old creeps flying until the next game.
  Kiln could do it in one scene with a script; the rebuild keeps the scenes apart.
- **Game Over, then the title**: Godot shows "Game Over" for two seconds, then "Dodge the
  Creeps!" again before the Start button. Here the Game Over scene shows "Game Over" and Start.
- **`#creep` at load**: an expect or trigger must name a tag that exists when the scene loads,
  so `play.kiln` has one creep (`creep0`) waiting off screen, freed by `rules.ts` on the
  first tick.
- **`solve`** wins `play.kiln` only with `--step 20` (47,410 states, the same answer as
  before). With the default 5-tick holds it gives up: the goal is a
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
