---
name: kiln
description: Make, check and finish small 2D or 3D games with Kiln, a deterministic game engine driven from text files and a CLI (or one MCP tool). Use it when asked to build a game or level with Kiln, to make a Kiln scene pass `kiln test`, or to work on the Kiln engine itself.
---

# Kiln

Kiln is a game engine whose user is an agent. A game is a folder of short text files (`.kiln` scenes).
The engine runs a scene without a window, and the scene's own `expect` lines say whether it works.
The same scene and the same input give the same result on every machine.

This page is enough to make a game that passes its checks. `kiln guide` is the full manual (about 6 KB).

## Setup

Node 24 or newer, nothing to install:

```
git clone https://github.com/SeoJunLee-code/kiln
node kiln/src/cli.ts guide
```

Below, `kiln` means `node /path/to/kiln/src/cli.ts`. Every command prints `ok ...` and exits 0 when it
succeeds. Problems are lines `E Kxxx file:line what (hint: ...)`; the exit code is 1 when an expect fails
and 2 for an error in the scene or the command.

## Make a game: the loop

```
kiln new mygame                      # game.kiln (a starter level), kiln.json, AGENTS.md, CLAUDE.md, .mcp.json
kiln check mygame/game.kiln          # parse and validate; fix every E line
kiln solve mygame/game.kiln --out mygame/game.input   # the engine finds key presses that win
kiln test mygame/game.kiln --input mygame/game.input  # judge the expect lines; exit 0 = pass
kiln done mygame                     # the whole game: check, tests, loads, a play-through
```

1. Write what "working" means as `expect` lines first. Replace the starter `game.kiln` or edit it; `kiln.json` names the scene the game starts in.
2. `check`. If a line starts with `fix {"edits":[...]}`, those are exact text replacements that fix the error above it.
3. `solve` prints the input it found and writes it to `--out`; that input meets the `reach`, `gone` and `event` goals while keeping every `never`.
   If it gives up, the level is too hard or impossible: change the level, not the expects.
4. `test` with that input. A test without `--input` plays with no keys pressed.
5. `done` passes when the folder checks, every scene has expects and passes with its `NAME.input`.
   Its note `no one has looked at the screen yet` is a reminder, not a failure: `kiln look SCENE --input FILE`
   saves a picture (it needs Chrome or Edge), and `kiln test ... --view` prints the end as text.

## A whole game that passes

Save as `hop/hop.kiln`, then run `kiln solve hop/hop.kiln --out hop/hop.input` and
`kiln test hop/hop.kiln --input hop/hop.input`. It prints `ok tick=900 ... passed=3 failed=0`.

```kiln
# Hop: jump onto the ledge, take the key, reach the door.
world hz=60 gravity=0,30

prefab hero
  box 0.8 0.9
  vel
  body
  ctrl 6 jump=12
  sprite @ white
prefab key
  box 0.5 0.5
  tag key
  trigger hero got-key despawn-self
  sprite k gold
prefab spike
  box 1 0.4
  tag spike
  sprite ^ red
prefab door
  box 0.8 1
  trigger hero win
  sprite D limegreen

entity map
  pos 0 0
  tiles spawn=@:hero,k:key,D:door,^:spike
    ############
    #..........#
    #......k...#
    #.....###..#
    #@...^....D#
    ############

expect gone #key by 900
expect event win by 900
expect never hero #spike
```

## Scene grammar (the part most games need)

```
world hz=60 gravity=X,Y [seed=N]     once, optional; no gravity = top-down
prefab NAME                          a template: components, no pos; used by tiles spawn=
entity NAME                          one thing; its components follow, indented 2 spaces
  COMPONENT values                   positional or name=value
expect ...                           a check, at the top level
# comment
```

Units: 1 = one cell. **y grows down**: up is a smaller y. 60 ticks = 1 second at `hz=60`.
Speeds are cells per second: `ctrl 6` moves 0.1 cell a tick. An entity with no `pos` (a `tally`, a `when`) is fine.
Hand-written inputs must time turns into 1-cell openings exactly; let `solve` write inputs when it can.

| Component | Meaning |
|---|---|
| `pos x y` | corner with the smallest x and y |
| `box w h` | size; needed for collisions and triggers |
| `vel` | velocity; anything that moves needs it |
| `ctrl speed [jump=N]` | moved by the keys; `jump=0` (the default): walks in 4 directions (top-down, no gravity), `jump>0`: platformer with `body`, `up` jumps |
| `body` | falls with gravity, stands on solids |
| `solid` | blocks movers |
| `pace axis min max speed` | walks to and fro (an enemy, a platform): its `pos` on that axis turns at min and max; needs `vel` |
| `tag NAME` | a group; refer to it as `#NAME` |
| `trigger TARGET EVENT [action=...]` | when TARGET (a name or `#tag`) starts to overlap it, emit EVENT. Actions: `despawn-self`, `despawn-other`, `load:FILE` (go to another scene); join with `+` |
| `sprite [glyph] [color]` | how it looks (a character in the ASCII view, a CSS colour) |
| `tiles spawn=C:PREFAB,...` | a grid: the rows follow, indented 4 spaces, one character per cell. `#` is a solid wall, `.` is empty, C spawns PREFAB there |

One prefab spawned once keeps its name (`hero`). Spawned several times they are `key1`, `key2`, ...; use a `#tag` for them.

Expects (A and B are entity names or `#tags`, N is a tick):

```
expect reach A B by N      A overlaps B at some tick <= N
expect never A B           A never overlaps B (touching edges is not overlapping)
expect gone A by N         A (all with that tag) was removed by tick N
expect event NAME by N     some trigger emitted NAME by tick N
expect at N A.comp.field OP VALUE    OP: < <= > >= == !=   (e.g. expect at 120 hero.pos.x > 5)
```

Order ("the exit opens only after every gem"): count the events with a `tally`, and let a `when` remove a
solid gate when the count runs out. A trigger alone fires whenever it is touched, so without a gate
`event win` can pass before the gems are taken.

```
prefab gate
  box 1 1
  solid
  tag gate
entity gems
  tally got-gem 3 -1 then=open      n goes 3, 2, 1; at 0 it emits open (gems emit got-gem)
entity opener
  when open despawn:#gate           each time open is emitted: remove every #gate
expect event open by 900
```

`kiln guide rules` has lives, timers and restarts the same way.

Input files (written by `solve`, or by hand): one line per change, `TICK ACTION down|up`.
Actions: `left right up down a b enter`.

## When something fails

- `check` errors name the line and usually the nearest valid word (`did you mean 'sprite'?`).
- A failed expect says what happened instead: `FAIL ... gone #coin by 600 -- still alive, #coin at 7.25,1.25`.
- `kiln test SCENE --input FILE --view` prints the final state as ASCII; `--watch hero.pos` prints values during the run.
- `solve` that gives up twice on the same level: change the level (lower a jump, widen a gap) instead of raising `--budget`.
- An unknown component or field: `kiln schema COMP` prints its fields; `kiln guide TOPIC` covers physics, joints, cameras,
  3D, menus, sound, network play and more (`kiln guide` lists the topics).

## Over MCP

`kiln mcp` serves everything as one tool `kiln` with `cmd=...` (`guide`, `check`, `test`, `solve`, `apply`, `done`).
`kiln new` writes the `.mcp.json` for it. `apply` writes files, checks and tests in one call.

## Working on the engine itself

- Tests: `npm test` (all), `npm run test:affected` (only what your change touches).
- `node scripts/hashes.ts --check`: every example in `examples/` must end in the same state hash as `examples/HASHES`,
  on Linux, macOS and Windows. A change that moves a hash on purpose says why in the pull request.
- The simulation uses fixed-point numbers and a fixed order: no `Math.random`, no clocks, no floats in game state.
- How to send a change and which checks it must pass: [CONTRIBUTING.md](CONTRIBUTING.md). Open tasks are written as
  issues with a baseline, steps to reproduce, a done-when condition and a test command.
