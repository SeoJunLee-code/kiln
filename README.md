# Kiln

[![ci](https://github.com/SeoJunLee-code/kiln/actions/workflows/ci.yml/badge.svg)](https://github.com/SeoJunLee-code/kiln/actions/workflows/ci.yml)
[![M8ven Score](https://m8ven.ai/badge/mcp/seojunlee-code-kiln-h7aptf?v=58e7bcd9f265c13271abb980b1803d21)](https://m8ven.ai/mcp/seojunlee-code-kiln-h7aptf?s=readme)

English | [한국어](README.ko.md)

Kiln is an open-source game engine built for AI agents: a game is a few short text files, the same input gives the same result on Linux, macOS and Windows, and the engine tests, plays and finishes its own levels without a window. Agents start from [SKILL.md](SKILL.md).

**[Play the examples in your browser](https://seojunlee-code.github.io/kiln/)** — built from this repository by `kiln build`; pick a scene from the menu. It has on-screen buttons on a phone. **[Progress](https://seojunlee-code.github.io/kiln/progress/)**: the scoreboard, the roadmap, what outside people have done, and games made with Kiln.

## The numbers, and how to get them yourself (v0.1.0)

| What | Number | Run this in a fresh checkout (Node 24) |
|---|---|---|
| Same result on every machine | 46 example scenes replay to the same final state hash on Linux, macOS and Windows (CI); your machine must print `ok hashes match` | `node scripts/hashes.ts --check` |
| The engine finishes its own levels | `kiln solve` wins level 1 of the Platformer demo at tick 335 after 30,623 states, the same with 1 or 4 threads | `node src/cli.ts solve proof/demos/platformer/level1.kiln` |
| 2D physics, whole tick | Kiln's whole tick with `physics=box2d` (Box2D v3 built to WebAssembly by Kiln itself, 4 threads) against Kiln with Rapier before (main 6c08eca), p95 per tick, median of 5 fresh processes taken in turn on one 4-core cloud VM (Intel Xeon 2.10 GHz, Linux, Node 24). Two re-runs on 2026-12-21, Kiln f9ef7e9 and 94b6e97, 4 threads against kiln-base: six Box2D benchmark scenes 10.1× to 35.5× (22,020-body many_pyramids 35.5×, 5,051-body pyramid 22.5×) and 12.5× to 37.8× (37.8×, 23.9×); all 5 repeats gave the same hash in every scene. Times differ by machine; the ratio is what is claimed | `npm ci --prefix backends/rapier && node bench/physbench/backend.ts run --base <checkout of 6c08eca> --engines kiln-base,kiln-box2d,kiln-box2d-t4 --repeats 5 --out p.jsonl && node bench/physbench/backend.ts report p.jsonl` ([steps](docs/PHYS2D30-2026-12-19.ko.md)) |
| 2D physics, default and built | A 2D scene with rigid bodies and no `physics=` runs on Box2D, also in a built game. Six Box2D benchmark scenes against main's Rapier (5e16f08), same p95 method: 9.5× to 17× on one thread, 5.9× to 10× in the single-thread compat build that a page without cross-origin isolation gets. A built 2D physics game's backend: Rapier 4.39 MB (gzip 1.66) → Box2D 0.62 MB (gzip 0.23); the page fetches 4.53 → 0.47 MB | `npm ci --prefix backends/rapier && node bench/physbench/backend.ts run --base <checkout of 5e16f08> --engines kiln-base,kiln-default,kiln-default-t4,kiln-default-compat --repeats 5 --out d.jsonl && node bench/physbench/backend.ts report d.jsonl`; `node bench/box2dweb.ts` ([steps](docs/BOX2D-DEFAULT-2026-12-19.ko.md)) |
| 3D physics backend (negative result) | Rapier 3D deterministic (Kiln's 3D backend) against Box3D and Jolt (cross-platform deterministic), both built to WASM, on four scenes (1,000 and 2,000 crates from `bench/physics.ts`, Box3D's large pyramid and many pyramids), backend step p95, median of 5 fresh processes on one 4-core cloud VM. Every engine gives the same hashes on Linux, macOS and Windows, and the same at 1 and 4 threads. At 1 thread Box3D is 2.5× to 3.3× faster and Jolt 0.5× to 1.9×. That is below the 10× bar set before measuring, so 3D stays on Rapier. Native Box3D is only 3.3× to 3.9× faster, so swapping the backend alone cannot reach 10× | `npm ci --prefix bench/physbench && node bench/physbench/backend3d.ts run --repeats 5 --out p3.jsonl && node bench/physbench/backend3d.ts report p3.jsonl` ([result](docs/PHYS3D-2026-12-19.ko.md)) |

Changes are listed in [CHANGELOG.md](CHANGELOG.md).

Game engines assume a human looking at an editor window. An agent using them pays for that: verbose scene files, results it can only check by looking at pixels, and runs that differ every time. Kiln is designed the other way round.

- **Everything is text.** Scenes are short, diffable files. There is no required editor.
- **Deterministic core.** Fixed tick, fixed-point math, fixed system order. The same scene and input give the same state hash; CI checks this on Linux, macOS and Windows.
- **Headless verification.** `kiln test` runs a scene without a window and checks `expect` lines written in the scene itself.
- **Cheap observation.** An ASCII view and one line per entity instead of screenshots.
- **Machine-readable errors.** Every error has a code, a `file:line` and a hint, and all errors are reported in one pass. `check` also warns about parts of a scene that load but silently do nothing, such as a controller without a velocity or a trigger that points at a name nobody has.
- **The engine can play its own levels.** `kiln solve` searches for an input that meets a scene's goals, so a level is shown to be finishable without anyone playing it.
- **One MCP tool.** An agent connects over MCP and gets the whole engine as a single tool.

![The 3D example in the browser player: lit boxes and OBJ meshes with shadows, and the live state, checks and controls beside it](docs/arena3d.jpg)

## Where it stands

Kiln is young: its history starts in late November 2026. The long-term aim is an engine that agents can take from prototype to a shipped, good-looking game — the role Godot plays for human teams. Today it is a small core: boxes, circles and polygons in 2D, boxes and meshes in 3D, with first steps into models, materials and rigid bodies.

Every feature is held against Godot and Unity on the [scoreboard](docs/PARITY.md), and a feature counts only when a check in CI fails if it breaks. On 2026-12-17 it has 64 rows: **42 gated in full, 12 gated in part** (the check is real, the feature is not yet level with its bar), **6 that work** but have no check, and **3 that are not there**. All 46 examples are won by `solve` from nothing. What is taken next, and when each step counts as done, is the [roadmap](ROADMAP.md).

| Works today | Not yet |
|---|---|
| Text scenes, 48 built-in components, levels drawn as character grids with prefabs | Custom shaders, animation blending and IK, shadows from point lights |
Fixed-point simulation on x, y and z; swept box collision; polygons (`poly`, corners as a list, which may bend inwards) on solids, triggers, movers, pushed crates and rigid bodies; circles (`round`) for blocking, overlap and rolling; bouncing (`bounce`) and `friction`; a solid, a trigger, a mover or a pushed crate met as its `rot` or `quat` turns it (`poly turned`: ramps, slanted walls and blades, in 3D about any axis), a solid that spins where it stands sweeps what it turns into, and a turned mover (by `rot` or `quat`, about any axis) meets circles, polygons and turned solids as it stands; triggers that emit events and remove things (keys, doors, pickups); pacing guards; pushable crates; moving platforms of any outline that carry what stands on them, push what stands in their way and, when they spin, take their rider round; a body that walks up stairs and slopes (`body step=H`); a character the keys walk goes on along a slanted wall; the 3D view draws circles and polygons | A round or polygon mover that is not turned, against a solid a `quat` turns (its holding box is used); polygons that cross themselves |
| Rotation as fixed-point state: an angle (`rot`) or a quaternion (`quat`), drawn in 2D and by WebGPU | Parent-child transforms |
| Rigid bodies (box, ball, capsule, cylinder, cone) and joints (fixed, ball, hinge, slider, rope, spring) through an optional backend, Rapier's deterministic build: same hash on Linux, macOS and Windows, they block and shove the character, and `solve` searches through them | 2D rigid bodies |
| Path finding on a grid (`nav`): movers walk around what is solid | Navigation meshes, avoidance between movers |
| Network play by rollback (`world players=2`, to 64), with a relay, a lobby and rejoining, or an authoritative server that runs the game (`kiln relay --scene`); `synctest`: each tick, go back a few ticks and run again, and say the first tick that comes out different (state a rollback would lose) | State hidden from a cheating peer |
| 2D: sprites and sprite-sheet animation, a color or an image per tile character, labels, buttons, entities pinned to the screen; 2D particles, drawn the same on every replay | Layout containers, text input |
| Sound files on events and one looping music track | Positional sound, fades |
| Keyboard, touch and gamepad | Remapping, analog values |
| Several levels (a trigger loads the next scene) and a score or lives that go along (`tally`, `keep`) | Saving to disk |
| `expect` checks with explanations on failure; TypeScript scripts with a determinism check | Asset pipeline |
| Browser player: Canvas 2D, and lit, shadowed boxes and OBJ meshes for 3D scenes, drawn with WebGPU (WebGL2 where the browser has none) | Images, glyphs and labels in 3D |
| glTF 2.0 models (.glb, .gltf) with metallic-roughness materials and textures, on WebGPU; tested on Godot's exports and on eighteen of Khronos's sample models | Morph targets, vertex colours; environment lighting; Blender's exports are untested |
| `look`: the scene (or one model) drawn in a headless browser, returned to the agent as a picture; `profile`: the time and count of each stage of a tick, and a Chrome trace file | An editor for people (the player's panel changes values only), a profiler of script functions |
| `set`: change a value at a tick and go on, headless or in the player's panel, and write it into the scene; `fuzz`: play a scene with random keys from a seed and say what breaks | Changing world settings (gravity) while it runs |
| `solve`: automatic search for a winning input, pressing the keys scripts read and buttons | Holds each key for a chosen number of ticks (`--step`); in 2D its distance estimate ignores gravity |
| `build`: export to a static web folder; `desktop`: a single-file program that opens the game in an installed Chrome or Edge window (unsigned); MCP server and CLI | Mobile export; signed desktop installers |

Claude Code has built games with Kiln over its MCP server ([proof/lite](proof/lite/RUN.md), [proof/compare](proof/compare/README.md)). A comparison with Godot on held-out specs is under way and has no verdict yet. No human has play-tested a game yet. The detailed status is the [scoreboard](docs/PARITY.md); the maintainers' working notes and known limits are in [docs/STATE.md](docs/STATE.md) (Korean).

## Download

**[Get the latest release](https://github.com/SeoJunLee-code/kiln/releases/latest)**: unzip and run. Node is inside, there is nothing to install.

| Your computer | Kiln and Node | With the drawing engine |
|---|---|---|
| Windows (x64) | `kiln-VERSION-win32-x64.zip`, 38 MB | `kiln-VERSION-win32-x64-engine.zip`, 197 MB |
| macOS (Apple silicon) | `kiln-VERSION-darwin-arm64.zip`, 43 MB | `kiln-VERSION-darwin-arm64-engine.zip`, 164 MB |
| Linux (x64) | `kiln-VERSION-linux-x64.zip`, 48 MB | `kiln-VERSION-linux-x64-engine.zip`, 172 MB |

Take the small one if Chrome or Edge is installed: only commands that draw a picture (`look`, `trial`) need a browser. The `-engine` one brings Electron for that. Intel Macs and arm64 Windows or Linux have no zip; use a checkout ([Try it](#try-it)). Then, in the unzipped folder (on Windows `.\kiln.cmd` in place of `./kiln`):

```
./kiln new mygame
./kiln solve mygame/game.kiln --out mygame/game.input
./kiln test mygame
```

**Kiln is not signed**, so the system may stop the first start:

- **Windows**: at "Windows protected your PC", choose More info, then Run anyway. Or, before unzipping: right-click the zip, Properties, tick Unblock.
- **macOS**: run `xattr -dr com.apple.quarantine kiln-*` once, where you unzipped it.
- **Linux**: no warning. Unpack with `unzip`, which keeps the programs executable.

To check that a zip is the one the release was made with, compare its SHA-256 with its line in the release's `SHA256SUMS.txt`:

- Windows (PowerShell): `Get-FileHash kiln-*.zip`
- macOS: `shasum -a 256 kiln-*.zip`
- Linux: `sha256sum --ignore-missing -c SHA256SUMS.txt` (it prints OK)

## Try it

Needs Node 24 or newer. No dependencies, no build step. (A 2D scene's rigid bodies run on Box2D, which needs nothing installed; scenes with `physics=rapier`, every 3D physics scene, need one optional package: `npm ci --prefix backends/rapier`.)

```
git clone https://github.com/SeoJunLee-code/kiln
cd kiln
npm test
node src/cli.ts test examples/platformer.kiln --input examples/platformer.input --view
node src/cli.ts play examples/platformer.kiln
```

For the 3D example, open the printed URL with `?scene=arena3d.kiln` (arrows or WASD to walk, Space to jump).

`play` prints a local URL; add `?scene=cave.kiln` to open another scene from the same folder. What you press there is recorded as an input script, so a play session can be replayed headless with `kiln test SCENE --input FILE` and gives the same state hash.

The same page is where a person checks what an agent did. Step through the run one tick at a time, back as well as forward (`,` and `.`), and click an entity to read its components, change a value at a tick and save it into the scene. `play SCENE --before OLD.kiln` (or `--before HEAD`, any git revision) puts the game as it was beside the game as it is, runs both on the same input and lists what differs.

## Start a game with an agent

```
node src/cli.ts new ../mygame
```

This writes a starter scene, an `AGENTS.md` (and `CLAUDE.md`) that tells an agent how to work with Kiln, and a `.mcp.json` that connects the engine as an MCP tool. Open the folder in Claude Code, or any agent that reads those files, and ask for a game.

**One line, no clone (not on npm yet).** Once the package is published, which waits for the maintainer's approval, this will be `npx kiln-engine new mygame`. Until then the same works from a packed copy, and CI runs it on Linux, macOS and Windows ([scripts/npxcheck.ts](scripts/npxcheck.ts)):

```
npm pack                                  # in a checkout: kiln-engine-0.1.0.tgz, about 1.8 MB
npx --yes ./kiln-engine-0.1.0.tgz new mygame
npx --yes ./kiln-engine-0.1.0.tgz solve mygame/game.kiln --out mygame/game.input
npx --yes ./kiln-engine-0.1.0.tgz test mygame
```

The `AGENTS.md` and `.mcp.json` it writes start the installed copy with `node`. Installed this way Kiln has no Rapier backend, so `physics=rapier` and 3D physics scenes still need a checkout with `npm ci --prefix backends/rapier`; 2D physics (Box2D) needs nothing.

## Ship it

```
node src/cli.ts build mygame/level1.kiln --out dist
```

`dist` then holds the player, the engine modules it needs and everything next to the scene, as plain files any static host can serve (GitHub Pages, itch.io, an S3 bucket). The demo linked at the top is produced this way on every push.

For a desktop program, with Node 25.5 or newer:

```
node src/cli.ts desktop mygame/level1.kiln --out mygame-app
```

The one file (`.exe` on Windows) is Node's single executable application with the built game inside. It opens the game in a window of the Chrome or Edge installed on the player's machine, so it carries no renderer of its own; it is about the size of Node, is not signed, and does not run network play. Each platform builds its own file.

## A scene

```
world hz=60 gravity=0,30

entity hero
  pos 1 9
  box 0.8 1
  vel
  body
  ctrl 5 12

entity ground
  pos 0 10
  box 20 1
  solid

entity flag
  pos 15 9
  box 1 1
  trigger hero win

expect event win by 300
expect at 300 hero.body.grounded == 1
```

Levels can be drawn as a grid, one character per cell. Characters named in `spawn` become entities built from a prefab (see [examples/dungeon.kiln](examples/dungeon.kiln)):

```
prefab coin
  box 0.5 0.5
  tag coin
  trigger hero coin despawn-self

entity map
  pos 0 0
  tiles spawn=@:hero,o:coin,D:door
    #########
    #@..#..o#
    #.#.#.#.#
    #o#...#D#
    #########

expect gone #coin by 600
```

An entity written by hand takes a prefab's components with `like` (what it writes itself wins), so a 3D level places a gem in three lines:

```
entity gem_a
  pos 5.7 -3.1 -13.3
  like gem
```

Values are positional or `name=value`. `node src/cli.ts schema` prints the component reference in a compact form meant to be pasted into an agent's context.

Expectations (`A` and `B` are entity names or `#tags`):

| Form | Passes when |
|---|---|
| `reach A B by N` | A overlaps B at some tick ≤ N |
| `never A B` | A never overlaps B during the run |
| `gone A by N` | A was despawned by tick N |
| `event NAME by N` | a trigger emitted NAME by tick N |
| `count NAME OP VALUE at N` | the number of NAME events by tick N compares true |
| `at N A.comp.field OP VALUE` | the comparison holds at tick N |

When a check fails, the output says what happened instead:

```
FAIL examples/maze.kiln:45 reach player exit by 240 -- closest gap 5.2 at tick 0, player at 1,1
```

Input scripts are one `TICK ACTION down|up` per line. Actions: `left right up down a b`.

**One scene, several checks.** An input file may carry `expect` lines of its own; they replace the scene's for that run. `kiln test DIR` runs every scene with its `NAME.input`, and once more for each `NAME.CASE.input` beside it, so "the door stays shut with two gems" is one small file ([examples/level1.wait.input](examples/level1.wait.input)) and not a copy of the level.

**A scene ends where it loads another.** A trigger with `load:FILE` ends the scene at that tick, headless as in the player: the run stops, the last line says `load=FILE`, an event count asked for at a later tick is final and a field asked for at a later tick has no value. `kiln test SCENE --input FILE --follow` goes on into the loaded scene with that scene's `NAME.input`, and so on, which plays a whole game from its first level to its ending in one command:

```
scene level1.kiln tick=426 hash=6023ce5f passed=3 load=level2.kiln
scene level2.kiln tick=886 hash=900348c1 passed=8 load=level3.kiln
scene level3.kiln tick=671 hash=4ab2b31b passed=8 load=end.kiln
ok tick=1 hash=505dfab4 passed=1 failed=0 path=level1.kiln>level2.kiln>level3.kiln>end.kiln
```

**Values go along.** `tally coin` on an entity counts the `coin` events, and `keep tally` on the entity of the same name in both scenes starts the next one with the number the last one ended on ([examples/level1.kiln](examples/level1.kiln)). `--follow` and the browser player carry it the same way and reach the same hash; a scene run by itself starts from its own file. See `kiln guide levels`.

`solve` treats a load the same way: a route through a trigger that restarts the level is not an answer.

## Let the engine prove a level can be finished

```
$ node src/cli.ts solve examples/cave.kiln --out cave.input
0 right down
...
ok solved tick=280 states=804 wrote=cave.input
```

Because a run is fully determined by scene and input, the engine can search the input space: over which keys are held for the next few ticks, merging states that are the same. An answer is replayed through the normal path before it is reported. If nothing works it says which goal is still open and draws where its furthest attempt ended:

```
fail no input reaches the goals by tick 120; best run met 0/1, still open: gone gem by 120
furthest attempt, tick 20:
origin 0,0
#######
#.h#.g#
#######
fail tick=20 states=94
```

Every example is won by `solve` from nothing; `tests/solveall.test.ts` keeps it so. Measured on 2026-12-04 in a cloud container (4 cores, Node 24, one run, default options; orchard3d, boulders3d and depot3d added on 2026-12-08 the same way; `node scripts/solveall.ts` prints this table on your machine):

| Example | Tick | States | s | | Example | Tick | States | s |
|---|---|---|---|---|---|---|---|---|
| alley | 370 | 359 | 0.1 | | maze | 185 | 1,928 | 0.3 |
| arena3d | 320 | 130 | 0.1 | | mill3d | 300 | 73 | 0.1 |
| avenue3d | 180 | 46 | 0.1 | | mist3d | 220 | 49 | 0.0 |
| boulders3d | 100 | 26 | 0.0 | | nook3d | 80 | 21 | 0.0 |
| bounce | 130 | 1,562 | 0.2 | | orchard3d | 100 | 26 | 0.0 |
| cave | 280 | 804 | 0.1 | | orrery3d | 180 | 43 | 0.0 |
| crane3d | 180 | 43 | 0.1 | | patrol | 180 | 195 | 0.0 |
| crypt3d | 180 | 1,075 | 0.2 | | platformer | 250 | 256 | 0.0 |
| depot3d | 80 | 18 | 0.0 | | quarry3d | 260 | 63 | 0.9 |
| diamond3d | 200 | 45 | 0.2 | | quest | 375 | 703 | 0.1 |
| dungeon | 210 | 192 | 0.0 | | ramp3d | 200 | 48 | 0.1 |
| fence3d | 200 | 51 | 0.0 | | rig3d | 40 | 11 | 0.0 |
| ferry | 585 | 7,056 | 1.9 | | robot | 175 | 364 | 0.0 |
| gallery3d | 80 | 18 | 0.0 | | roll3d | 140 | 60 | 0.2 |
| garden | 255 | 256 | 0.0 | | slope | 230 | 236 | 0.0 |
| gauntlet | 240 | 549 | 0.1 | | sokoban | 175 | 3,000 | 0.2 |
| glow3d | 100 | 23 | 0.0 | | stroll | 110 | 87 | 0.0 |
| lamps3d | 100 | 23 | 0.0 | | title | 1 | 2 | 0.0 |
| lanterns3d | 100 | 26 | 0.0 | | tumble3d | 120 | 32 | 0.1 |
| level1 | 187 | 586 | 0.1 | | turnstile | 355 | 356 | 0.1 |
| level2 | 105 | 152 | 0.0 | | vault | 280 | 251 | 0.0 |
| lift | 185 | 232 | 0.0 | | windmill | 170 | 323 | 0.0 |
| marbles | 185 | 149 | 0.0 | | | | | |

"Tick" is when the winning input meets every goal, "States" how many distinct states the search kept. They include a title screen won by a tap ([examples/title.kiln](examples/title.kiln)), a goal set off by a shoved crate ([examples/alley.kiln](examples/alley.kiln)), a crate-pushing puzzle ([examples/sokoban.kiln](examples/sokoban.kiln)), a gap crossed only by riding a lift ([examples/lift.kiln](examples/lift.kiln)), a key and a door ([examples/vault.kiln](examples/vault.kiln)), a corridor of pacing guards where the crossing has to be timed ([examples/gauntlet.kiln](examples/gauntlet.kiln)) and a push that wins through rigid-body physics ([examples/tumble3d.kiln](examples/tumble3d.kiln)). The search tries inputs that get nearer to a goal first; it has been tried with one controllable character in small levels, and it gives up (and says so) when it runs out of states. `at` expectations are not searched for.

## 3D

`pos`, `vel` and `box` take an optional third value, and a scene that uses it is simulated on three axes with the same code and the same guarantees. Adding an `eye` component makes the player draw it in perspective (see [examples/arena3d.kiln](examples/arena3d.kiln)):

```
world hz=60 gravity=0,30

entity hero
  pos 1 -1 1
  box 0.8 1 0.8
  vel
  body
  ctrl 5 10 xz
  eye 0 -8 9

entity floor
  pos 0 0 0
  box 12 1 12
  solid
```

The camera is the `eye` line: an offset from its entity, which it looks at. `turn=30` swings the offset round the entity, `drag=1` lets the player swing it with the pointer (the arrow keys then go by the view: up walks away from the camera), and `wall=1` brings it closer rather than let a wall hide the entity. `sky COLOR fog=16` sets the color behind everything and how far the fade to it reaches ([examples/mist3d.kiln](examples/mist3d.kiln)). Both renderers draw these the same.

A 3D level can also be drawn as a floor plan. `plane=xz` lays a tile map flat, with `depth` as the wall height ([examples/crypt3d.kiln](examples/crypt3d.kiln)):

```
entity map
  pos 0 -1 0
  tiles plane=xz spawn=@:hero,k:key,D:door,E:exit
    ###########
    #@..#.....#
    #.#.#.###.#
    #.#...#E#.#
    #.#####D#.#
    #k........#
    ###########
```

![The floor plan above, drawn by the player](docs/crypt3d.jpg)

`--top` prints the same picture back as text, so an agent can check a 3D level without a screenshot.

`y` grows downward, so things above the floor have negative `y`. A sprite can name an OBJ file (`sprite color=gold mesh=gem.obj`); OBJ is text, so an agent can write one. The mesh is drawn fitted to the entity's box, while collision stays the box. One sun with shadows.

A sprite can also name a glTF model (`mesh=crate.glb`, or a `.gltf` with its `.bin` and images beside it). WebGPU draws it with its metallic-roughness materials and textures ([examples/gallery3d.kiln](examples/gallery3d.kiln)); `clip NAME` plays one of its animations, skinned or not, as a function of the tick ([examples/rig3d.kiln](examples/rig3d.kiln)). `check` reports anything in the file that would not be drawn. `light orange range=4` puts a point light at an entity ([examples/lamps3d.kiln](examples/lamps3d.kiln); WebGPU); `light cone=40` makes it a spot that shines down as the entity's `rot` or `quat` turns it, and `light shadow=1` has it cast shadows, up to four lamps at once (WebGPU, parts of their own, `spot` and `shade`). `sky bloom=1.5` makes light brighter than 1 glow round its edges, a chain of WebGPU passes shipped only to a game that asks for it ([examples/glow3d.kiln](examples/glow3d.kiln)). `sky ao=1` shades corners and contacts where surfaces close a point in (screen-space ambient occlusion, in the same part; [examples/nook3d.kiln](examples/nook3d.kiln)), and `sky taa=0.5` draws half the pixels each way and rebuilds the whole frame from the frames before, moved with the camera (temporal upscaling, in the same part; [examples/fence3d.kiln](examples/fence3d.kiln)). `sky cascades=3` splits the sun's shadow into three maps by distance from the camera, sharp near it and reaching out to the fog (WebGPU, a part of its own; [examples/avenue3d.kiln](examples/avenue3d.kiln)). `sky lamps=300` lights with up to 300 lamps instead of the 32 nearest the view: the view is cut into cells and each pixel adds only the lamps that reach its cell (clustered lighting, WebGPU, a part of its own; [examples/lanterns3d.kiln](examples/lanterns3d.kiln)). `sky cull=1` sends every box once and lets a compute pass pick, each frame, the ones the camera and the sun's map take, drawn by indirect draws: moving the camera through thousands of boxes costs the CPU nothing per box, and the picture is the same to the pixel (GPU culling, WebGPU, a part of its own; [examples/orchard3d.kiln](examples/orchard3d.kiln)). `sky lod=1` draws a model far from the camera from a simplified copy, a half, a quarter or an eighth of its triangles, whose surface stays within about one pixel of the full one; the copies are made offline from the model's own corners (`play` makes them when the page asks, `build` writes them beside the model as `NAME.glb.lod`), and the compute pass picks the level when culling is on the GPU (levels of detail, WebGPU; [examples/boulders3d.kiln](examples/boulders3d.kiln)). `sky vram=1` gives the GPU each model's images in the block formats it samples without unpacking them, a quarter of the memory of plain RGBA or less (BC1 or BC3 on a desktop, ETC2 on a phone), with their mipmaps; they are made offline like the levels (`build` writes both families beside the model as `NAME.glb.bc` and `NAME.glb.etc2`, and the renderer takes the one its GPU has), and a normal map stays as it was (compressed textures, WebGPU; [examples/depot3d.kiln](examples/depot3d.kiln)). `rot 25 axis=y` turns an entity about one axis and `quat` holds a full orientation; both are simulation state, in fixed-point, and both can spin ([examples/orrery3d.kiln](examples/orrery3d.kiln)).

Rigid bodies come from a physics backend. A 2D scene with `rigid` bodies runs on Box2D v3 without naming it (built into the game by `build`: threaded where the page is cross-origin isolated, as `kiln desktop` serves it, else a single-thread build with the same results); a 3D scene names `world ... physics=rapier` (a 2D one may too). `rigid` marks a body; bodies stop the character, who shoves them along and can stand on them; `impulse x y z` gives a body one shove and `force x y z` a steady push (a script kicks a body by adding `impulse`); and `solve` finds the push that wins ([examples/tumble3d.kiln](examples/tumble3d.kiln)):

```
world hz=60 gravity=0,30 physics=rapier

entity ball
  pos 3.5 -0.8 4
  box 0.8 0.8 0.8
  rigid ball bounce=0.3
  sprite color=tomato mesh=ball.glb
```

## Scripts

A scene line `use ./game.ts` loads a script that adds components and systems. See [examples/patrol.ts](examples/patrol.ts).

```ts
export default (k) => {
  k.component('patrol', 'walks between x=min and x=max', [
    { name: 'min', type: 'fx' }, { name: 'max', type: 'fx' }, { name: 'speed', type: 'fx' }]);
  k.system((w) => {
    for (const id of w.query('patrol', 'pos', 'vel')) { /* ... */ }
  });
};
```

Scripts must stay deterministic. `Math.random`, `Date`, timers and similar are rejected at load (K121); use `w.rand()` and `w.tick`. The check is a simple text scan, so it catches the obvious cases only.

## Use from an agent (MCP)

```json
{ "mcpServers": { "kiln": { "command": "node", "args": ["/path/to/kiln/src/cli.ts", "mcp"] } } }
```

The server exposes one tool, `kiln`, with a `cmd` argument (`check`, `run`, `test`, `solve`, `apply`, `done`, `map`, `look`, `schema`, `guide`, `fuzz`, ...). `guide` returns the core manual in one call (about 5,900 characters; a test keeps it under 6,000). Parts only some games need (`guide physics`, `guide view`, `guide script`; over MCP `topic=physics`) are named there in one line each and read on demand, so a new component does not make every agent's first call longer. With that an agent does not have to read this README or the source. One tool instead of many keeps the definition an agent carries in context small. The tool declares all four MCP hints as booleans: `readOnlyHint: false`, `destructiveHint: true` (`apply`, `tune save=true` and `out=` write files in the game folder), `idempotentHint: false`, `openWorldHint: false` (it reaches nothing outside the machine).

The server also keeps an agent from paying twice for the same thing. A run is determined by its files, so the same call on unchanged files is answered from memory (a failing `solve` is not waited for again). Passing expect lines are counted rather than listed, the same error in several scenes is one line, and anything folded comes back whole with `cmd=more id=N`. `look` sends the frame at half size, then only the part that changed, and nothing when the picture is the same (`detail=full`, `detail=x,y,w,h` or `detail=text` for more or less). `done` says in one call whether a game is finished (checks, expects, tests, loads and a play-through from the first scene), `map` describes the game folder, `apply solve=true` writes the inputs `solve` finds, and `guide recipes` lists the examples as tested games to start from. What this saves, and what has not been measured yet, is in [docs/COST-2026-12-01.ko.md](docs/COST-2026-12-01.ko.md) (Korean).

## Is it actually smaller?

One measurement so far: the maze example, with its play-through and checks, is 729 characters in Kiln and 4,937 in a hand-written Godot 4 equivalent (scene, scripts and a GUT test). That is one small game, the Godot files were not run in Godot, and tokens were not counted with a real tokenizer. Details and caveats are in [bench/](bench/README.md).

## How fast is it?

On one laptop, single thread, no rendering, at the speed the laptop sustains (its first seconds are about three times faster): 1,000 falling bodies among 1,000 solid blocks take about 3 ms per tick, and 5,000 among 1,000 about 12 ms, inside a 60 Hz frame; 10,000 among 5,000 take about 31 ms, which is not. Collision candidates come from a coarse grid rebuilt each tick. The script and the full table are in [bench/PERF.md](bench/PERF.md).

Rigid bodies (the Rapier backend) on the same laptop: a pile of 500 crates and balls with four characters walking through it takes about 8 ms per tick, 1,000 take about 22 ms. Roughly three quarters of that is the solver. The table, with what a save and a restore cost, is in [bench/PHYSICS.md](bench/PHYSICS.md). All of these are one run on one machine.

To measure your own machine the same way others do, run **KilnBench v0.1**: four scenes (100,000 moving entities, 100,000 falling bodies, `solve` on every example, the bytes of a built game), counts that must match on every machine and times that are compared only under the same conditions. The rules, the command and a first result are in [bench/KILNBENCH.md](bench/KILNBENCH.md); share a result with the "Benchmark result" issue form.

## Roadmap

The aim is Godot's feature set, kept in a form an agent can write and check. [docs/PARITY.md](docs/PARITY.md) is the scoreboard: every feature against Godot and Unity, and one rule — a feature counts only when a check in CI fails if it breaks. [ROADMAP.md](ROADMAP.md) orders the work into Now, Next and Later, each step with the condition that says it is done, and lists the open engineering challenges in physics, rendering and search. Comparisons of speed with another engine follow [bench/PROTOCOL.md](bench/PROTOCOL.md): same scene, same settings, same machine.

The plan is two editions over one shared core, so a small game does not carry what a large one needs: **Lite** (runs without WebGPU, no dependencies; the bar is Godot for 2D and Unity for phones) and **Standard** (an integrated GPU with WebGPU; the bar is Godot for 3D). One scene format and the same agent tools in both. A third, Unreal-class edition (Ultra) was dropped on 2026-12-02. `check` says which edition a game needs and why (`--edition lite` makes more an error), and `build` ships only the parts a game uses, within a byte budget: a 2D Lite game carries 79,998 bytes of engine (27,976 gzipped), a 3D Lite game 120,454.

Where the two gates stand ([docs/PARITY.md](docs/PARITY.md), "Gates"):

- **Lite.** The proof game, Gem Vault, was built by an agent with no person helping ([proof/lite/RUN.md](proof/lite/RUN.md)) and runs far above 60 fps on one Windows laptop, with the GPU and without ([proof/lite/FPS.md](proof/lite/FPS.md)). Left: what the rebuilds of the three Godot 2D demos the gate names leave out for want of a part (rebuilt with new assets on 2026-12-05 in [proof/demos](proof/demos), each won by `solve`; read in [docs/DEMOS.md](docs/DEMOS.md)); a phone; limits for memory and time to the first frame; and the verdict of the held-out comparison with Godot, whose runs are done and whose screen judging is not.
- **Standard.** A reference build of the proof game, a third-person collect-and-jump game in three levels, plays headless from title to end ([proof/standard](proof/standard/SPEC.md)). Left: an agent building it from the spec, a character made in another tool, 60 fps measured, no allocation per tick for rigid bodies that keep moving (at rest they allocate nothing), navigation and network play, and the rows still at none (2D rigid bodies, parallel simulation).

## Safety

A scene can load a script with `use`, and a script is ordinary code that runs with your permissions. Treat a scene from someone else the way you would treat a program. `play` listens on localhost only, and both `play` and `build` take only game assets (scenes, scripts, images, meshes, sounds) from the scene's folder; other files there are not served or copied.

## Support Kiln

Kiln is free and open source. Support goes by bank transfer; there is no GitHub Sponsors page. The details, what donations are used for and the sponsor list are also on the [Kiln website](https://seojunlee-code.github.io/kiln/about/).

<!-- kiln:support:start -->
The account details have not been filled in yet. Please do not send anything until they are here.

- **Bank:** _(Not filled in yet)_
- **Account holder:** _(Not filled in yet)_
- **Account number:** _(Not filled in yet)_

**What donations are used for:** _(Not filled in yet)_
<!-- kiln:support:end -->

Sponsors are listed only in the form they agreed to (a name, a nickname, or not at all). Amounts are not published. How a sponsor is added: [docs/SPONSORS.md](docs/SPONSORS.md).

## Sponsors

<!-- kiln:sponsors:start -->
_No sponsors yet._
<!-- kiln:sponsors:end -->

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup, the checks a pull request must pass and how hard each kind of issue is; [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains the engine. Issues labelled [good first issue](https://github.com/SeoJunLee-code/kiln/labels/good%20first%20issue) each say how to reproduce the problem and what done looks like; larger open problems are the engineering challenges in [ROADMAP.md](ROADMAP.md). Things CI cannot run (a phone, a real gamepad, another browser, a person playing) are reported with the "Test result" issue form.

## License

Kiln is dual-licensed under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE), at your option. See [LICENSE](LICENSE).
