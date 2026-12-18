# Platformer (a Kiln Lite rebuild of Godot's "2D Platformer")

A side-view platformer in three levels. A robot runs, jumps, jumps once more in
the air and shoots. Each level has 7 coins (21 in all, as in the Godot level).
Taking the last coin of a level opens the gate in front of the flag, and the
flag loads the next level. After level 3 comes `end.kiln`. The coin count is
kept across levels (`tally` + `keep`).

Keys: left/right run, up jumps (press up again in the air for the second jump),
`a` (Space, Z) fires, down and up together drop through a one-way platform.
Escape (or the II button in the corner) pauses; Resume (or Escape again) goes on.

| Scene | What it holds |
|---|---|
| `level1.kiln` | the meadow: blocks, two floating platforms (the left one one-way, tiles `-`), one crawler |
| `level2.kiln` | a one-way ferry (`pace x`) over spikes, a crawler, a lift (`pace y`) up a shaft |
| `level3.kiln` | a slanted platform (`poly`, `body step`), a spike pit, a crawler in a tunnel too low to jump over: it has to be shot |
| `end.kiln` | "You win" and the coin count |
| `test_jump.kiln` | the double jump reaches a star one jump cannot (`.single`), and the jump cut (`.cut`) |
| `test_gun.kiln` | one bullet destroys a crawler and the cooldown holds back a second; touching a crawler resets the robot (`.hurt`) |
| `art.ts` | writes the pictures (`robot.svg`, `crawler.svg`, `coin.svg`, `spark.svg`, the three blocks) and sounds (`jump`, `shoot`, `coin`, `explode`, `hurt`, `music`) |

## How it maps to the Godot demo

The numbers come from `player/player.gd`, `gun.gd` and `enemy.gd`, at 64 px =
1 unit: walk 4.7 u/s (300 px/s), jump 11.3 u/s (725), gravity 33 u/s² (2100),
fall speed at most 10.9 u/s (700), acceleration 28 u/s² (1800), bullet 13.3 u/s
(850) for 1 s with a 0.3 s cooldown. The double jump multiplies the sideways
speed by 2.5, and letting go of up while rising keeps 0.6 of the rise.
`ctrl` and `body` do the walking, jumping and collision. `rules.ts` does what
they cannot: the acceleration, the double jump, the jump cut, the fall speed
and the gun (it spawns a bullet; a bullet that touches an `#enemy` destroys it,
event `kill`). Coins, the moving platforms, the crawlers, the gates, the score
and the level changes are components.

| Godot | Here |
|---|---|
| `robot.webp`, clips `idle`, `run`, `jumping`, `falling` picked in `player.gd` | `robot.svg`, `anim 8 clips=idle:0*6;1,run:2-5,jump:6,fall:7`: the state picks the clip, the sheet is mirrored going left |
| `enemy.webp`, clip `walk`; `CapsuleShape2D` | `crawler.svg`, `anim 2 clips=walk:0-1 play=walk`; `round` on a box wider than tall (a capsule on its side) |
| `coin.webp` spinning; `CircleShape2D` | `coin.svg`, `anim 6 clips=spin:0-5`; `round` |
| the bullet's `CircleShape2D` and its trail | `round` on the bullet and `particles` fading from yellow (`rules.ts`) |
| the explosion and the coin's sparkle | `particles ... image=spark.svg` with `to` and `grow` |
| jump, double jump at `pitch_scale = 1.5`, shoot, coin, enemy hit on `AudioStreamPlayer2D` (positional), music as an autoload | `sound on=jump:jump.wav,jump2:jump.wav^1.5,shoot:shoot.wav!,coin:coin.wav!,kill:explode.wav!,hurt:hurt.wav music=music.wav fade=1` (`!`: from where it happens; with `fade` the same music goes on across levels) |
| the tile set; `one_way` tiles | `paint=#:grass.svg,-:clay.svg` (and `stone.svg`, `clay.svg`); `oneway chars=-` |

## Simplified or left out, and why

- **The robot can be hurt.** In Godot nothing hurts it and nothing ends. Here
  touching a crawler or spikes puts it back at the start of the level
  (`when hurt reset:hero`), so a level has something to avoid and the
  `expect never` lines mean something. The spikes and the gates are new.
- **The goal** is the one DEMOS.md suggests: all 21 coins, then the flag.
- **One-way platforms** (`oneway`, since 2026-12-17): level 1's left floating
  platform (one-way tiles, as Godot's `one_way` tiles) and level 2's ferry (as
  Godot's moving platforms) are one-way. Level 1's right platform stays solid:
  with both one-way and the round coins and crawler, `solve` did not win in
  366,045 states (200 s); with the left one only it wins in 30,623 states (all
  solid: 11,103). Level 2's lift stays solid too: one-way, the hero can jump up
  through it in the shaft and `solve` took 58,158 states (33 s) instead of 33,366.
- **The pause** (`pause`, since 2026-12-17): Escape pauses, as `game.gd` sets
  `tree.paused`, and a Resume button (`menu`) is drawn only while paused. Godot's
  menu also has the coin count, Split screen and Quit, and fades in by tween.
- **The camera** follows the robot and is held inside the level (`camera 14 8
  limit=1`: what the scene spans at its start), as Godot's `limit_*` hold it.
- **The parallax background** is one layer of faint clouds (`sprite alpha=30
  parallax=40`: they move at 40% of the camera's motion) in levels 1 and 3, not
  Godot's four layers of pictures; they are drawn over the tile map, not behind it.
- **The platform on a path over two axes**: `pace` moves along one axis, so
  there is one platform along x (the ferry) and one along y (the lift). A script
  could move one along a path; the rebuild keeps `pace`.
- **Crawlers turn at fixed points** (`pace min max`), set at the ends of their
  floor, not by ray casts at a ledge or wall. They do not fall. A script could
  look ahead for a ledge; the rebuild keeps `pace`.
- **Slope details** (`floor_stop_on_slope`, constant speed on slopes) are
  whatever `body step` does.
- **The `_weapon` clips** (the robot holding the gun while it shoots) and the
  crawler's `destroy` clip: the robot keeps its clips while shooting, and a
  crawler that is shot is gone at once, in a burst of sparks.
- **The wind shader and additive light** on the plants: there are no plants.
- **Left out**: split screen, fullscreen keys, touch buttons.

## Assets and licence

All new: no file, picture or sound comes from godot-demo-projects. The pictures
and sounds are written by `art.ts` (`node proof/demos/platformer/art.ts` writes
the same bytes again). Everything here is under the Kiln repository's licence.

## Check it

```
node src/cli.ts check proof/demos/platformer --edition lite
node src/cli.ts test proof/demos/platformer
node src/cli.ts test proof/demos/platformer/level1.kiln --input proof/demos/platformer/level1.input --follow
node src/cli.ts solve proof/demos/platformer/level1.kiln   # also level2, level3
node src/cli.ts done proof/demos/platformer
```

`solve` wins all three levels with its default settings, and the `.input`
files are its answers. Level 2 is the slow one (33,836 states, about 35 s on a
loaded container). It has to wait for the lift.
