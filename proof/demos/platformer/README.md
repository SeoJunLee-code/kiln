# Platformer (a Kiln Lite rebuild of Godot's "2D Platformer")

A side-view platformer in three levels. A robot runs, jumps, jumps once more in
the air and shoots. Each level has 7 coins (21 in all, as in the Godot level).
Taking the last coin of a level opens the gate in front of the flag, and the
flag loads the next level. After level 3 comes `end.kiln`. The coin count is
kept across levels (`tally` + `keep`).

Keys: left/right run, up jumps (press up again in the air for the second jump),
`a` (Space, Z) fires.

| Scene | What it holds |
|---|---|
| `level1.kiln` | the meadow: blocks, two floating platforms, one crawler |
| `level2.kiln` | a ferry (`pace x`) over spikes, a crawler, a lift (`pace y`) up a shaft |
| `level3.kiln` | a slanted platform (`poly`, `body step`), a spike pit, a crawler in a tunnel too low to jump over: it has to be shot |
| `end.kiln` | "You win" and the coin count |
| `test_jump.kiln` | the double jump reaches a star one jump cannot (`.single`), and the jump cut (`.cut`) |
| `test_gun.kiln` | one bullet destroys a crawler and the cooldown holds back a second; touching a crawler resets the robot (`.hurt`) |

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

## Simplified or left out, and why

- **The robot can be hurt.** In Godot nothing hurts it and nothing ends. Here
  touching a crawler or spikes puts it back at the start of the level
  (`when hurt reset:hero`), so a level has something to avoid and the
  `expect never` lines mean something. The spikes and the gates are new.
- **The goal** is the one DEMOS.md suggests: all 21 coins, then the flag.
- **One-way platforms**: Kiln has none. Every platform is solid from all sides.
- **The platform on a path over two axes**: `pace` moves along one axis, so
  there is one platform along x (the ferry) and one along y (the lift).
- **Crawlers turn at fixed points** (`pace min max`), set at the ends of their
  floor, not by ray casts at a ledge or wall. They do not fall.
- **Slope details** (`floor_stop_on_slope`, constant speed on slopes) are
  whatever `body step` does.
- **Look and sound**: glyphs and Kiln colours, no sprite sheets or named clips
  (Kiln animates one row of frames only), no wind shader, no additive light.
  The parallax background is one layer of three faint clouds (`sprite alpha=30
  parallax=40`: they move at 40% of the camera's motion) in levels 1 and 3, not
  Godot's four layers of pictures; they are drawn over the tile map, not behind it. Particles are plain squares (on a coin and a
  kill). No music or sound effects (no pitched or positional sound).
- **The camera** follows the robot and is held inside the level (`camera 14 8
  limit=1`: what the scene spans at its start), as Godot's `limit_*` hold it.
- **Left out**: the pause menu, split screen, fullscreen keys, touch buttons.

## Assets and licence

All new: no file, picture or sound comes from godot-demo-projects. The game
draws only Kiln glyphs, colours and shapes and has no image files. Everything
here is under the Kiln repository's licence.

## Check it

```
node src/cli.ts check proof/demos/platformer --edition lite
node src/cli.ts test proof/demos/platformer
node src/cli.ts test proof/demos/platformer/level1.kiln --input proof/demos/platformer/level1.input --follow
node src/cli.ts solve proof/demos/platformer/level1.kiln   # also level2, level3
node src/cli.ts done proof/demos/platformer
```

`solve` wins all three levels with its default settings, and the `.input`
files are its answers. Level 2 is the slow one (about 33,000 states, about
20 s on the machine where it was made). It has to wait for the lift.
