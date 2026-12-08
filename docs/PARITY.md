# Parity scoreboard

Where Kiln stands against Godot 4 and Unity 6, feature by feature (Unreal Engine 5
is shown in some tables for reference; since 2026-12-02 it is the bar for no row).
This file is the roadmap: work means moving a row to the right. The order the rows
are taken in is [`ROADMAP.md`](../ROADMAP.md).

## The rule

**A feature that can regress without a check failing does not count.**
Keeping what works is worth more than adding what is new.

| Status | Meaning |
|---|---|
| none | not there |
| works | implemented and seen working once, by a person or a manual run |
| **gated** | a check in CI fails if it breaks: a test, a state hash, a reference image or a budget |

Only **gated** rows count toward a gate below. A new feature lands together with
its check; a change that turns a gated check red is fixed or reverted before
anything else is added.

A row whose Kiln cell says **gated** and then names a part in brackets is
**gated in part**: the check is real, but the row is not level with its bar.
Such a row does not close a gate by itself and is counted apart from the rows
gated in full (rule added 2026-11-27).

Counted on 2026-12-08, 62 rows: **23 gated in full, 26 gated in part, 7 works,
5 none**, and one row that is a number (platforms). By the edition column of
the tables:

| Edition | gated in full | gated in part | works | none | number | rows |
|---|---|---|---|---|---|---|
| all | 16 | 3 | 6 | 0 | 0 | 25 |
| Lite | 6 | 12 | 0 | 1 | 0 | 19 |
| Standard | 1 | 11 | 1 | 2 | 1 | 16 |
| — | 0 | 0 | 0 | 2 | 0 | 2 |

The edition of a row is the lowest edition whose gate needs it. `all` is the
shared core. The two rows that were `Lite?` (a row the three Lite demos may need) are Lite since
the demos were read on 2026-12-05 ([`DEMOS.md`](DEMOS.md)). `—`
is what code cannot close. `tests/parity.test.ts` holds every row to an edition
and these numbers to the tables, and fails when a row names a test file, an
example, a reference image or a linked file that does not exist, or says
**gated** with nothing in its check column.

Re-checked row by row on 2026-12-04, when Ultra left the scoreboard: every test
file, example and reference image a row names exists, and what a row says it
lacks was read against the tests of 2026-12-03. Five rows were Ultra's: the two
that Godot also has (post effects, a profiler) are now Standard, and the three
only Unreal has are in "Left with Ultra" at the end, outside the count.

Three kinds of check, because they fail differently:

- **State** is exact. The simulation is integer fixed-point, so the same scene
  and input give the same hash on Linux, macOS and Windows. CI compares hashes.
- **Images** are compared with a tolerance, on one reference environment only
  (Linux CI, software rasterizer). Pixels differ across GPUs, drivers and shader
  compilers, so identical images across machines are not a goal.
- **Speed** is checked in CI by counts that do not jitter (search states, draw
  calls, bytes). Wall-clock time is measured on the reference PC only, by
  [`bench/PROTOCOL.md`](../bench/PROTOCOL.md).

## Editions

Kiln is planned in two editions over one shared core: **Lite** and **Standard**
(a third, Ultra, was removed on 2026-12-02 by the owner's decision). The plan
and its rules are in [`EDITIONS.md`](EDITIONS.md). An edition is defined by the
machine a game must run on, not by a rival engine. Other engines are the bar row
by row: each row is held against whichever of Godot and Unity does that thing
best. The agent-first rows belong to the core and hold in both.

| Feature | Edition | Kiln | Check |
|---|---|---|---|
| `check` names the lowest edition a game needs, and why | all | **gated** | `tests/edition.test.ts`: the edition of every example is written down; each kind of use is reported with its line; a folder needs the largest edition of its scenes |
| A feature above a given ceiling (`--edition`) is an error | all | **gated** | K140 with the line of every use, also for entities spawned from a prefab; at or under the ceiling the output is unchanged |
| A game ships only the parts it uses | all | **gated** | `tests/edition.test.ts`: a 2D game is built with the player alone, a 3D one adds the two renderers, a model file adds the glTF reader, a physics scene adds the backend. Decided from what the game folder holds; a part a scene asks for and the build lacks is a page error |
| Exported size within a byte budget, per edition | all | **gated** | engine bytes of a built game: 2D Lite 85,000, 3D Lite 122,000, Standard with everything 4,630,000, and what a 2D and a 3D Lite game send gzipped 29,000 and 43,000 (`tests/edition.test.ts`). Measured on 2026-12-04: 79,325 / 118,279 / 4,573,530 bytes, gzip 27,771 / 41,940. The Lite budgets were raised to what PR #37 measured (drawing between ticks, culling, the solid index kept across ticks); every change and what it cost is in [`EDITIONS.md`](EDITIONS.md), "Where the line falls today" |
| A game of a lower edition reaches the same hash under a higher one | all | works | browser test: a 2D and a 3D Lite game built without the parts they do not use reach the headless hash (two scenes, 90 ticks, nothing pressed). Not every example, and there is no way yet to run one game under a named edition |
| Lite features drawn by both renderers | Lite | **gated** | the reference images shared by WebGL2 and WebGPU |
| Allocation per tick in the simulation path: Lite no more than measured, Standard none | all | **gated** (the engine's own tick; not physics, nav, network or what a script asks for) | On the reference PC a tick that changes nothing allocates about 1 byte and a played tick 20 to 65 in the Lite examples (`bench/alloc.ts`; 5 to 11 KB before), and 100,000 entities add nothing (`bench/CROWD.md`). `tests/alloc.test.ts` holds ceilings over four examples and over 10,000 moving entities. Rigid bodies at rest and a mover against them allocate nothing since 2026-12-05 (`tumble3d` in the test; about 19,000 bytes a tick before); a body that keeps moving costs about 200 bytes a tick inside the Rapier bindings (`quarry3d` held under 1,000); `nav` and the network snapshots allocate; `w.query` in a script builds a new list |
| Parallel simulation reaches the serial hash | Standard | none | no parallel code yet |
| `check` reports the edition per axis (drawing, physics, world, network) | all | **gated** | one line per axis above Lite; `nav` sets world, `players=` sets network. The scenes drawn only by WebGPU must be exactly those whose drawing is Standard |
| Budgets per edition: exported bytes, memory, time to first frame | all | works (Lite, bytes gated; the other two measured on the PC) | bytes are gated in the row above. Memory after loading and time to the first frame: [`proof/lite/START.md`](../proof/lite/START.md) (`bench/start.ts`), reference PC only, no phone, no limit set |
| A proof game per edition, built by an agent, at 60 fps on that edition's reference machine | all | works (Lite, on the PC; no phone) | `proof/lite`: spec, game and run record; tests replay it headless and in a browser. Frame rate measured on the reference PC by the protocol ([`proof/lite/FPS.md`](../proof/lite/FPS.md), 24 runs of 60 s): 1% low never under 247 fps without a frame cap, with the GPU or with it turned off, and no frame over 16.67 ms on the display. Not measured on a phone; with the page's CPU slowed 4x, one run of three had a 1% low of 52 fps. CI cannot check time; it holds a frame of the largest level to 90 Canvas 2D calls (`tests/proof.test.ts`). Standard: a reference game of three levels ([`proof/standard`](../proof/standard/PLAN.ko.md)) is won headless from the title to the end by `tests/standard.test.ts`, but it was written by an engine session and not by an isolated agent, its character was not made in another tool, and its frame rate has not been measured |
| Agent cost per edition: tokens for one spec, failures repaired without a person | all | works (Lite and the held-out specs: runs recorded, nothing judged on a screen) | [`proof/lite/COMPARE.md`](../proof/lite/COMPARE.md): the same spec built once on Kiln before its fixes (7 failures repaired, 105 turns, $0.73), once after (0, 44 turns, $0.43) and once on Godot 4.7.2 (0, 45 turns, $0.73, 29 minutes against 4, and three and a half times the bytes of game: the agent wrote the rules, the solver and the test runner itself). One run each, so the spread is unknown; the spec was written by Kiln, and the engine was fixed for it between the two Kiln runs, so it shows nothing about which engine is cheaper. The comparison that counts is planned in [`EDITIONS.md`](EDITIONS.md), "Winning, not only matching". Since then the held-out specs H1 to H3 were run three times on each of three setups (Kiln, Godot, Godot with the best agent tooling found for it), and the sealed specs S1, S2 and S4 three times on Kiln only; `bench/agent-runs.jsonl` holds 48 runs (`node scripts/ledger.ts report`). None has been judged on a screen, so there is no verdict ([`proof/compare`](../proof/compare/README.md)) |

## Where Unity is the bar

| Feature | Edition | Unity | Kiln | Check |
|---|---|---|---|---|
| Frame rate on a phone and on a low-end laptop | Lite | yes | none | touch is tested with synthetic events only; never run on a phone |
| 100,000 entities: time per tick | Standard | yes (DOTS) | works | measured on a laptop-class PC (`bench/CROWD.md`): 100,000 moving entities took about 14 ms on 2026-11-28, but 18 to 19 ms on the same PC and the same commit on 2026-11-29 (current code 19 to 24 ms), so they do not reliably fit 60 Hz; 100,000 falling bodies that each test for collision do not (50 to 96 ms across those runs). One thread; the machine's speed moves these numbers more than the code does; no check holds the time. 2026-11-30, a cloud container (4 cores, one thread used), the same machine before and after, final hashes unchanged: moving entities 17.6 -> 5.7 ms, falling bodies 53.0 -> 13.2 ms. Half of a tick had been the look-up of each entity's components by name; the tick now keeps them beside the answer to its query until someone gains or loses a component. `bench/CROWD.md` still shows the laptop's numbers from before: it has to be run again there before this row says 60 Hz |
| Number of platforms a game ships to | Standard | 20+ | 4 (the web, and a desktop file for each of Linux, macOS and Windows that opens in an installed Chrome or Edge) | `tests/edition.test.ts` (build) and `tests/desktop.test.ts` (the desktop file built and its self-test run on 3 OSes) |
| Assets and plug-ins made by others | — | yes | none | code cannot close this |

## Agent-first (Kiln's own axis)

Neither engine was built for this; these rows are why Kiln exists.

| Feature | Edition | Kiln | Check |
|---|---|---|---|
| Scene as plain text, round-trips exactly | all | **gated** | tests |
| Every error at once, with codes and hints | all | **gated** | tests |
| Headless run with the same result as the browser | all | **gated** | every example in `examples/HASHES` (34 on 2026-12-04) replays in a browser to the headless hash, on 3 OSes (`tests/browser.test.ts`) |
| `solve`: the engine finds the input that wins a level | all | **gated** | tests, including a level won by pushing a rigid body, and one with gems in a maze, a door that opens last and guards that must not be touched (`count NAME == 0`). Distance follows the walls on tile maps, several maps side by side too, in 2D and on a 3D floor plan (`plane=xz`); a 3D scene whose walls are boxes gets a grid of half units, and under gravity a way needs ground under it. In 2D gravity is not looked at: a way through the air counts; a 2D scene with no tile map gets the same grid over its solid entities. A door that is shut pulls toward what takes it away: a trigger, read from the scene's lines (`despawn:REF`, also through `when` and a tally's `then`); a timer or a button with a key, by pulling along the way that will be there; a script, by asking it once before the search (the steered entity is put on each thing it could touch in a copy of the scene, and the walls gone a few ticks later are what that thing opens; walls that go only after several things were taken make each of those a key). A failure whose cause is the walls says so (`tests/solveway.test.ts`). A ball the keys push (`drive`) is searched with long holds first (20, 10, then 5 ticks), its ramps are ground, and a 3D failure is drawn from above (`tests/solveway.test.ts`, with a limit on states searched for each). `a` and `b` are tried when a script names them or a button has that key; a platform that moves, a wall a script changes or removes and gravity a script turns are part of the state searched (`tests/solvemoves.test.ts`). A button's key is pressed as a key going down, so a button answers it. A button on the screen is tapped when it does something, also one a script makes later (`tests/solvegain.test.ts`). Every example is won from nothing (`tests/solveall.test.ts`; on 2026-12-04 all 34, none taking 2 seconds in a cloud container, `node scripts/solveall.ts`). `solve` still holds each choice for a fixed number of ticks (`--step`), and what a script opens for a reason other than where the steered entity stands (a key held, a score) it finds only by trying |
| A scene ends headless where it loads another; `--follow` plays a game through its scenes | all | **gated** | `tests/cases.test.ts`: the run stops at the tick of the load and names the scene; counts asked for later are final; `--follow` replays the Lite proof game from level 1 to its ending in one command, stops at a failing scene, and gives up on a scene that loads itself. `solve` does not walk on through a load. Nothing is carried from one scene to the next |
| One scene checked for several things without copying it | all | **gated** | `tests/cases.test.ts`: `expect` lines in an input replace the scene's; `test DIR` runs each `NAME.CASE.input`; the three checks the first agent needed copied levels for pass against the levels themselves |
| `check` warns about parts that silently do nothing | all | **gated** | tests |
| One-call guide for an agent, kept small | all | **gated** | size budget in tests |
| MCP server | all | **gated** (protocol) | JSON-RPC test. One real client has used it (Claude Code, headless): [`proof/lite/RUN.md`](../proof/lite/RUN.md) |
| `look`: an agent sees what was drawn | all | **gated** | tests; over MCP the picture comes back in the reply |
| Real token cost of building a game, measured | all | works | one run, one model: 37,711 tokens written, 794,808 read (725,800 of them from cache), 7 m 4 s for the first run. `scripts/agentcost.ts` reads it from the run log (tested). Repeated runs and runs on Godot are in [`proof/compare`](../proof/compare/README.md): 48 runs on eight specs in `bench/agent-runs.jsonl`, summed by `scripts/ledger.ts` (tested in `tests/costtools.test.ts`); CI does not repeat them |
| A real agent builds a game to the end and repairs its own failures | all | works | twice: the Lite proof game. First run: 7 failures repaired without a person, 4 kinds of them Kiln's fault (listed in `proof/lite/RUN.md`). Second run, after those were fixed: none (`proof/lite/COMPARE.md`). Both games are kept working by `tests/proof.test.ts`; the runs themselves are not repeated by CI |
| The first tick where two runs differ is reported | all | **gated** (two versions of a game, or two players of a network game) | `test SCENE --before OLD.kiln|REV` (or `run`, also over MCP): both run with the same input, and the first tick they differ is said with what differs as scene text (`tests/cases.test.ts`). A network session says the tick it went out of sync (`tests/net.test.ts`). Two machines are not compared tick by tick, and `--follow` is not compared |

## 2D (Godot 2D is the bar)

| Feature | Edition | Godot | Unity | Kiln | Check |
|---|---|---|---|---|---|
| Sprites, tile maps, camera | Lite | yes | yes | **gated** | reference images of 17 2D scenes (`scripts/images.ts`) |
| Box collision, swept movement | Lite | yes | yes | **gated** | tests, hashes |
| Character walks up stairs; slopes | Lite | yes | yes | **gated** (stairs and slopes: `body step=H` walks up a ledge or a `poly` slope and stays on the ground going down either; in 3D too: a `poly` runs through the depth of its box, and a solid with `poly turned` is met as its `rot` or its `quat` turns it, so `rot 20 axis=x` is a ramp along z and a `quat` tilts a floor about two axes at once. A turned solid without `poly turned` is still its box to a mover, K334) | `tests/step.test.ts`: stairs of boxes and of solid tiles in 2D, both floor axes in 3D, a ledge higher than the step and a ceiling stop it, nothing is climbed from the air; a scene without `step` saves and hashes as before. Slopes and snapping down (2026-11-30): example `slope` in `examples/HASHES`, `tests/shapes.test.ts`. Turned solids and what a body rides on a slope (2026-12-01): `tests/outlines.test.ts` (feet on a plank turned 30 degrees and on a 3D ramp turned 20 degrees about x, both worked with sin and cos by hand to a thousandth; a turning plank lifts what it carries; `ride` names the slope every tick), examples `ferry` and `ramp3d`. Turned by a quaternion (2026-12-03): `tests/turned.test.ts` (a ramp turned by `quat` is walked as the same ramp turned by `rot`, to 0.0002; a plank turned about two axes is never entered, by a check of the 15 separating lines written apart from the engine) |
| Rotation | Lite | yes | yes | **gated** (drawn; met as turned by movers and triggers where the thing says `poly turned`; a spinning solid takes what stands on it round, 2026-12-03) | angle is hashed state on 3 OSes; reference image (`windmill`). Collision ignores it unless the thing says `poly turned` (`tests/outlines.test.ts`; triggers that stand turned or spin, a turntable and a seesaw that carry their riders round: `tests/turned.test.ts`, state pinned for 3 OSes) |
| Circle and polygon collision | Lite | yes | yes | **gated** (circles: `round`; polygons, also ones that bend inwards: `poly` on a solid, a trigger, a mover, a pushed crate or a rigid body; `bounce`: a mover keeps a share of its speed off what stops it, and something round with `bounce` leaves along the true angle and rolls off corners, circles and slopes. Since 2026-12-01: a polygon that moves goes by its corners (a mover, a pushed crate, a platform that carries what stands on it), a mover the keys walk goes on along a slanted wall, `friction` takes so much speed a second, and the 3D view draws a circle as a disc and a polygon as a prism. Since 2026-12-03: a polygon that bends inwards is cut into convex pieces and met as the whole, a rigid body with a `poly` has it as its collider, a moving solid of any outline pushes what it runs into, a trigger with `poly turned` stands as its `rot` or `quat` turns it, so do a mover and a pushed crate against boxes and tiles, and a solid that spins where it stands sweeps what it turns into (example `turnstile` in `examples/HASHES`). Since 2026-12-03 a mover turned by `rot` meets balls, polygons and turned solids by its own corners. Since 2026-12-04 a mover turned by `quat`, or about another axis, meets them too, as it stands (in 3D by their shadows; along the axis of a circle as the polygon of 32 sides around it, up to 0.48% of the radius short). Since 2026-12-05 a slow ball wedged between two surfaces (the corner of a V, the foot of a ramp against a wall) lies still; before, it kept a speed for ever. Not yet: a round or polygon mover that is not turned, against a solid a `quat` turns (it is met as the box that holds it); a polygon that crosses itself; turning a polygon given by its corners (only boxes turn)) | Rolling, bouncing and polygons (2026-11-30): examples `slope` and `bounce` in `examples/HASHES`, values checked by hand (a ball on a 1:2 slope gains 12 units/s each second under gravity 30, which is g sin cos; a box on a ramp stands at the ramp's height under its leading corner); `tests/shapes.test.ts`. Moving polygons, sliding and friction (2026-12-01): `tests/outlines.test.ts`, 19 tests with the stops worked by hand (a dart under half a wall stops at its upper side, against a circle at 12 - √5; along a wall at 45 degrees half the speed on each axis; at 6 with friction 3 still after 2 seconds and 6 units; a ball on a 1:2 slope gains 8.4 a second on x with friction 4 and rests with friction 20), 18 of which fail on the engine before the change; examples `ferry`, `alley`, `ramp3d` in `examples/HASHES`. `tests/round.test.ts`: where a circle stops against a corner, a side and another circle, worked by hand, in both directions on x and y; a stop is never an overlap; triggers and `reach` go by the circle; a part only games with `round` ship; example `marbles` in `examples/HASHES` on 3 OSes and replayed in a browser. Polygons that bend inwards, solids of any outline that push, rigid bodies with a `poly` (2026-12-03): `tests/shapes.test.ts` (pieces and their areas by hand; a mover in the notch of a U, at the step of an L, a ball that stays over the corner of a V), `tests/outlines.test.ts` (a wedge pushes at its point, a boulder at 1 + √0.91 from its middle; what rides is carried, not pushed), `tests/physics.test.ts` (a ball rolls off a rigid wedge and off a solid one, and falls into the hollow of a rigid cup); 18 tests that fail on the engine before the change. A second check written against another implementation of the same (2026-12-03): `tests/turnedcheck.test.ts`, 19 tests (the same turn as `rot` and as `quat`, a rigid ball and the core's ball at the same place in a V, each scene alone, after the others and in turn with them to the same pinned hash); example `quarry3d` in `examples/HASHES`. A turned mover against outlines (2026-12-03): `tests/turnedmeets.test.ts` (where a diamond stops against a ball and a wedge, worked by hand; a solid that spins fast goes through its turn in parts and never passes through what it sweeps). Turned any way (2026-12-04): seven more cases there worked by hand where the holding box and the turned mover differ (a die turned about y or x, by `rot` and by `quat`, against a wedge, a ball, a block a `quat` turns, and going along z into the end of a ball); example `diamond3d` in `examples/HASHES` (a crate turned by `quat` stops against a log 0.4 later than its holding box would) |
| Rigid bodies, joints | Standard | yes | yes | none in 2D (3D backend only). 3D has joints, see the row below | |
| Sprite animation | Lite | yes | yes | **gated** (one row of frames) | `anim FRAMES [fps] [idle]` on a sprite whose image is a row of frames: the frame is a function of the tick and the state (headless test), a browser test reads the frame color at six ticks and sees the mirror when the entity looks left; the facing is hashed state; reference image (`stroll`). No named clips, no atlas with rows, no per-frame timing, no events on a frame |
| Per-tile color and image | Lite | yes | yes | **gated** | `tiles paint=CHAR:COLOR,CHAR:IMAGE`: reference image (`garden`); browser test counts each painted color's cells in 2D and sees painted walls in both 3D renderers (colors only there); `check` rejects a malformed entry and warns about a character in no row, a missing image, an image in a 3D scene (K317, K312, K318). One image per character: no atlas, no auto-tiling, no animated tiles |
| Particles | Lite | yes | yes | **gated** (2D only, a drawing: no collision) | `particles` drips at a rate or bursts on an event, also where an entity that went on that event was; no dot is game state, and a replay or rewind draws the same ones (browser test, `tests/m1.test.ts`; K332 for lines that show nothing). Not drawn in 3D, no curves over a dot's life, no images |
| Audio (samples, music, mixing) | Lite | yes | yes | **gated** (a sample per event, one looping track, two volumes) | `sound EVENT:FILE,... [music=FILE] [vol] [mvol]`: the player starts the file when the event is emitted, and the track at the first key. Browser test: the files started in the player match the events of a replay; the part is rendered to a buffer (`OfflineAudioContext`) and the peaks show the sample at its loudness, `vol` halving it, the music still playing after its first pass, `mvol=0` and mute silencing it, a missing file reported. A game without `sound` ships without the part (1,224 bytes) and keeps the event tones. `check` warns about a malformed pair, a wrong file type, an event no trigger emits, a second sound line, a missing file (K325 to K327, K312). No positional or pitched sound, no per-sample volume, no fades or crossfade between scenes, no buses beyond the two; nobody has listened on a phone |
| UI (text, buttons, layout) | Lite | yes | yes | **gated** (labels, buttons, nine screen anchors) | `button EVENT [action] [key=]`: a click or tap on its box, or the named key, emits the event and does a trigger's actions (`load:FILE` for a title screen); it is input (`TICK NAME tap`), so it is recorded and replays headless. `pin WHERE [dx] [dy]`: drawn against an edge, a corner or the centre of the view in units of a twelfth of its shorter side, whatever the camera does. Headless test: tap, key, every tap counts, actions, a tap on a non-button is an error (K201), warnings K328 to K331. Browser test at two view sizes (wide and tall): the pinned boxes are where the rule puts them before and after the camera moves, clicks on and beside a pinned button and on one in the world, the recorded taps replay to the same hash; the title example draws its label inside the button and starts on the key. Reference image (`title`). No containers, rows or grids (every entity is placed by itself), no text wrapping or measured sizes, no hover or pressed look, no focus moving between buttons, no sliders, text fields or scrolling; 2D only; `solve` taps a button (since 2026-12-03 also one a script makes later, and since 2026-12-04 one it spawns under a new name: with a script, `test` checks a tap of a name the scene does not begin with at its tick, K201) |
| Gamepad | Lite | yes | yes | **gated** (standard layout, actions only) | the player asks the Gamepad API once a frame: d-pad or left stick past half way, button 0 is `a`, button 1 is `b`; a change becomes the same input line a key makes. Browser test with a synthetic pad: d-pad, stick under and over the threshold, both buttons, a pad that goes away, and the recorded input replays headless to the same hash. No analog values (the simulation has six on/off actions), no remapping, no rumble, no pad button for pause or restart; never tried with a real pad |
| Touch | Lite | yes | yes | **gated** | test with synthetic pointer events; not tried on a phone |
| State carried between levels | Lite | yes | yes | **gated** (named components of named entities) | `keep A,B` on an entity of the same name in both scenes: at a `load:` it starts the next scene with those components as they were at the tick of the load. `tally EVENT [n] [by]` is the built-in value (a score, lives), shown by a label as `%`. Headless test: handed over or not, save round trip, what is taken and what is refused; `--follow` and the browser player reach the same hash in the second level (browser test), and a restart there starts from what was handed over. No save to disk, no globals outside entities, nothing carried back to a scene left earlier |

## 3D rendering

| Feature | Edition | Godot | Unity | Unreal | Kiln | Check |
|---|---|---|---|---|---|---|
| Boxes and OBJ meshes, one shadowed sun | Lite | yes | yes | yes | **gated** | reference images, both renderers |
| Camera: turned, swung by the player, clear of walls; fog distance | Lite | yes | yes | yes | **gated** (`eye turn= drag= wall=`, `sky fog=`) | browser tests in both renderers: a turn of 90 puts the camera on +x and 360 draws what 0 draws; a wall between hides the entity without `wall=1` and not with it; a far box is nearer the sky color with a short fog; a drag swings the view only with `drag=1`, and an arrow key pressed in a turned view is recorded as the world action it became, which replays headless to the same hash. Reference image (`mist3d`, one for both renderers). The camera is a function of the tick's state and the drag: no smoothing, so it jumps when a wall comes between; it tests solids as unturned boxes, and under a ceiling the half height it keeps can be inside it; drag is the pointer only (no right stick, no pointer lock); the keys turn by quarter turns, so at 45 degrees "up" is 45 degrees off |
| WebGPU renderer | Standard | — | — | — | **gated** | held to the WebGL2 reference images; canvas output tested on Windows and macOS |
| Rotation and full transforms | Standard | yes | yes | yes | **gated** (WebGPU; no parenting) | quaternion is hashed state on 3 OSes; WebGPU-only reference image (`orrery3d`). Collision ignores it unless the thing says `poly turned` (2026-12-03: a box turned by a quaternion is met about all its axes) |
| glTF import | Standard | yes | yes | yes | **gated** (no morph targets or extensions) | reader tests; `check` reports what a model would lose (K315); WebGPU-only reference image (`gallery3d`). Skins and animations load (the row below). Files from this project's writer and from Godot 4.7.2's exporter (a texture in a subfolder is built and served). 18 of Khronos's sample models load with what each file holds, and `check`, `play` and `build` take each (`tests/gltfsamples.test.ts`); they are not held to reference images |
| PBR materials, textures | Standard | yes | yes | yes | **gated** (WebGPU) | reference image (`gallery3d`): metallic-roughness, base color, normal, occlusion and emissive maps, mipmaps; light from an environment map (`sky env=`, made by `scripts/envmap.ts`), also drawn as the backdrop (the part `web/sky.ts`), and Khronos PBR Neutral tone mapping. One sun; with no map, a fixed sky/ground ambient |
| Many lights, cascaded shadows | Standard | yes | yes | yes | **gated** (32 point lights without shadows; no cascades; WebGPU) | `light [color] [range] [power]` on an entity: browser test (the frame changes, and the walking light moves it) and reference image (`lamps3d`, plain and metallic-roughness materials). Only the sun casts a shadow, one map. Frame time with many lights is not measured |
| Skeletal animation, blending, IK | Standard | yes | yes | yes | **gated** (clips only: no blending or IK; WebGPU) | `clip NAME [speed] [from] [loop]` plays a glTF animation, skinned or not, as a function of the tick: tests on what Godot exported (`examples/bend.glb`), the pose against hand-worked places, a browser test that the same moment looks the same, reference image (`rig3d`). Vertices are posed on the CPU, once per distinct moment on screen; how many characters that holds is not measured |
| Post effects, temporal upscaling | Standard | yes | yes | yes | **gated** (tone mapping, bloom and screen-space ambient occlusion as WebGPU render graph passes; the occlusion darkens all light, not only ambient; no other effect, no temporal upscaling) | `sky bloom=`, `sky ao=` (the part `web/post.ts`, shipped only to a game that names one): reference images (`glow3d`, `nook3d`), the pass chains and their textures in `tests/graph.test.ts`, the part left out of a 3D build without them in `tests/edition.test.ts`. The WebGL2 fallback draws without them |

## Simulation and world

| Feature | Edition | Godot | Unity | Unreal | Kiln | Check |
|---|---|---|---|---|---|---|
| Deterministic across OSes | all | no | no | no | **gated** | hashes on 3 OSes |
| 3D rigid bodies, convex shapes | Standard | yes | yes | yes | **gated** (boxes, balls, capsules, cylinders, cones and six joints, Rapier backend) | pinned state hash and example hash on 3 OSes; browser replay equals headless; save and restore continue exactly; `solve` through physics; bodies stop, carry and are shoved by the character without overlap, also wedged against a wall; a body at 4 units per tick does not pass a thin wall; `impulse` and `force` from the scene or a script; a script puts a body somewhere or sets its speed, turn and spin, and a mover is stopped by it on that tick; WebGPU reference image (`tumble3d`); a body that runs into the character moves it by their weights, takes it along when a force drives the body, not through a wall, and a state saved meanwhile continues exactly; bodies a script writes to every tick stop a mover to a pinned hash; capsules, cylinders and cones come to rest at their size and block a mover; `joint` fixed, ball, hinge (limits, motor), slider (limits, motor), rope and spring end where written, pinned hash on 3 OSes, save and restore continue exactly, a dropped or despawned end lets go. Measured, not gated: about 500 bodies fit a 60 Hz tick on the reference laptop (`bench/PHYSICS.md`). No convex hull from a mesh, no triangle-mesh colliders, joints do not break under load |
| Navigation | Standard | yes | yes | yes | **gated** (grid paths; no navmesh, no avoidance, not for side-view jumping) | `nav` walks to a name or #tag around static solids and solid tiles, on a 2D plane or a 3D floor; walk round a wall without entering it, event on arrival, as close as possible when shut off and through once the door goes, saved state continues, pinned hash on 3 OSes, built browser game matches headless |
| Networking | Standard | yes | yes | yes | **gated** (rollback sessions through a relay; no lobby, no rejoin, no authoritative server, many players not measured) | `world players=N` and `ctrl player=N`; three peers over a delayed network reach one state that the recorded input reproduces headless, rigid bodies and joints included; a peer too far ahead waits; a drifted state is reported by hash; nonsense messages are dropped; the relay numbers players and starts when full; two browser pages play through the relay of `play`; only games for several players carry the part |

## Tools and platforms

| Feature | Edition | Godot | Unity | Unreal | Kiln | Check |
|---|---|---|---|---|---|---|
| Editor for people | Lite | yes | yes | yes | **gated** (values only: in `play` a value of an entity is changed at a tick and saved into the scene's lines; nothing is placed or moved by hand, made or deleted, and no tiles are painted) | `tests/supervise.test.ts`, in a browser: a value changed at a tick is kept through a rewind, undone, and saved into the scene; only the served page may save, only over a scene of the game, and not over a file changed since. `tests/set.test.ts`: the same as `set` and `save` from the command line and over MCP |
| Tools for the person who supervises: step through, look into, before and after | Lite | yes | yes | yes | **gated** (entities chosen by a click in 2D only; the comparison runs the current engine on both sides) | `tests/supervise.test.ts`, in a browser: `play` steps one or ten ticks back and forward, to the states the headless run has, with a replay or with what was played live; an entity chosen by name or by a click (2D view only) shows its components as scene text, with what the step changed marked; `play --before OLD.kiln` or `--before GITREV` runs the game as it was beside the game as it is and lists what differs by entity and component. A built game carries none of it (`tests/edition.test.ts`). A value can be changed there (the row above). 3D entities are chosen by name only, and the comparison runs the current engine on both |
| Profiler | Standard | yes | yes | yes | **gated** (the tick's stages headless, a trace file, the frame split and a GPU clock in `play`; no profiler of script functions, no memory view, no frame time held by CI) | `tests/profile.test.ts`: `profile` gives each stage's time and counts, the bytes and the hash `run` gives, and a run measured this way hashes as one that is not, tick by tick; `--trace` writes Chrome Trace Event JSON. `tests/frames.test.ts`: the GPU clock in both 3D renderers. A built game carries none of it |
| Web export | all | yes | yes | no | **gated** | build test; live demo. Every build writes `manifest.json` (each file's SHA-256, and its origin and licence where known); the same input gives the same bytes, and CI compares the manifest hashes of three builds across Linux, macOS and Windows (`tests/manifest.test.ts`, job `same-build`) |
| Desktop executable | Standard | yes | yes | yes | **gated** (needs an installed Chrome or Edge; unsigned) | `kiln desktop SCENE --out FILE` (Node 25.5+): one file with the built game, shown in a window of the installed browser. CI builds one on Linux, macOS and Windows and runs its self-test, which compares every file it serves (`tests/desktop.test.ts`); the window itself is not opened there. No renderer of its own, no installer or icon, no network play. The player page's side panel is hidden unless built with `--panel` (the same for `kiln build`) |
| Consoles | — | via partners | yes | yes | none | needs platform contracts, not code |

## Gates

Each gate also needs the edition rows above **gated** for that edition: its budgets, its proof game and its agent cost.

Since 2026-11-27 a gate also has a winning condition: on specs the engine was not fixed for, an agent finishes at least as often with Kiln as with the bar engine and for less. For Standard, frame rate and size are held to the same rule. How that is measured is in [`EDITIONS.md`](EDITIONS.md), "Winning, not only matching". All three held-out specs have been run on both engines, and the sealed specs S1, S2 and S4 on Kiln; none has been judged on a screen.

Where each gate stands, condition by condition, on 2026-12-04. The work that moves these is ordered in [`ROADMAP.md`](../ROADMAP.md).

### Lite

Runs without WebGPU and with no dependencies. Bars: Godot for 2D features, Unity for low-end and phone frame rate. Three of Godot's official 2D demos rebuilt in Kiln, each solved by `solve`, each row they use **gated**.

| Condition | State | Left |
|---|---|---|
| Rows | `all`: 16 in full, 3 in part, 6 works. Lite: 6 in full, 12 in part, 1 none (frame rate on a phone) | the rows the three demos use, gated in full |
| Three Godot 2D demos | named on 2026-11-28: 2D Platformer, Dodge the Creeps, 2D Role Playing Game (from `godot-demo-projects`). Read on 2026-12-05 ([`DEMOS.md`](DEMOS.md)): where each is, the licence of its code and of its assets, the rows each uses and what a rebuild lacks. Circles and polygons, and particles, are used, so both `Lite?` rows are now Lite. Rebuilt with new assets on 2026-12-05 in [`proof/demos`](../proof/demos): each passes its expects, needs nothing above Lite and is won by `solve` (Dodge the Creeps with 20-tick holds), its hashes pinned in `tests/demos.test.ts`; each README lists what it leaves out | what the rebuilds left out for want of a part (one-way platforms, a camera held inside the level, named clips, sound with pitch and place, text that wraps, focus between buttons: [`DEMOS.md`](DEMOS.md)); a person playing them |
| Budgets | bytes gated in CI; memory after loading and time to the first frame measured on the reference PC ([`proof/lite/START.md`](../proof/lite/START.md)) | a limit for memory and first frame; a measurement on the reference phone |
| Proof game | Gem Vault ([`proof/lite`](../proof/lite)): built by an agent, kept passing by `tests/proof.test.ts`, far above 60 fps on the PC with and without the GPU | a run on the reference phone |
| Agent cost | Gem Vault built once on each engine; held-out H1 to H3 run three times on each of three setups | the screen judging of H1 to H3 (the owner's), then the verdict by the rules |

Rigid bodies in 2D are not a Lite row: they are Standard on the physics axis.

### Standard

Runs at 60 fps on an integrated GPU with WebGPU. Bars: Godot for 3D features, Unity for entity counts and platforms.

| Condition | State | Left |
|---|---|---|
| Rows | 1 in full, 11 in part, 1 works, 2 none (parallel simulation, rigid bodies in 2D), and platforms | the parts each row names in brackets, and the two rows at none |
| glTF sample scenes within image tolerance of their references | 18 Khronos sample models load with what each holds (`tests/gltfsamples.test.ts`) | reference images for them, compared like the examples |
| A third-person demo at 60 fps on the reference PC | a reference game of three levels, won headless from title to end ([`proof/standard`](../proof/standard/PLAN.ko.md), `tests/standard.test.ts`) | its character made in another tool; the frame rate measured by [`bench/PROTOCOL.md`](../bench/PROTOCOL.md) |
| Budgets | bytes gated (4,630,000 with everything) | allocation per tick: none is the Standard budget; rigid bodies at rest allocate nothing, one that keeps moving about 200 bytes a tick inside the Rapier bindings, and `nav` and network snapshots allocate; memory and first frame not measured |
| Proof game by an agent | not run | the spec built by an isolated agent, as Gem Vault was for Lite |
| Agent cost | H3, a small 3D game with physics, run three times on each of three setups; not judged | the Standard proof spec on both engines |

## Left with Ultra

Ultra (a discrete GPU; bar: Unreal) was removed from the plan on 2026-12-02: the owner judged that it could not be built. Its gate's targets (a scene of 100M+ triangles, dynamic global illumination, 10,000 rigid bodies, 16 km² streamed, 64 players) are in the history of this file (`git log -p docs/PARITY.md`, before 2026-12-04). The rows that only Unreal has left the count with it. They are listed here so that nobody adds one back without deciding to: putting one back on the scoreboard means a row with an edition, and the owner's say.

| Left out | Godot | Unity | Unreal | Why it is not planned | What Kiln has nearby |
|---|---|---|---|---|---|
| GPU-driven culling, automatic LOD (Nanite class) | no | partial | yes | no scene of that size is a goal without Ultra | culling against the view and the sun's box on the CPU, in both 3D renderers (`tests/frames.test.ts`); no LOD |
| Dynamic global illumination (Lumen class) | partial | partial | yes | needs a discrete GPU, the machine Ultra was for | one sun with one shadow map, 32 point lights without shadows, a fixed sky and ground ambient |
| World streaming | no | partial | yes | no wide-world goal | scenes loaded one after another (`load:`), components carried with `keep` |
