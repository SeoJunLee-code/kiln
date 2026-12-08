# Editions

A plan, decided 2026-11-26. Read each row's state before assuming a thing exists: most of this page is not built.

Kiln will come in two editions, **Lite** and **Standard**, so that a small game does not carry what a large one needs. **Ultra was removed from the plan on 2026-12-02** (the owner's decision: Kiln will not build a high-end edition or an Unreal-class target). The word left the code on 2026-12-04 (`'lite' | 'standard'`, and `--edition` takes those two); where this page still names Ultra below, it is history. They are not three engines. There is one repository, one scene format and one set of agent tools; an edition is a name for how much of the engine a game uses.

## Words

| Word | Meaning |
|---|---|
| **core** | What every edition shares: `src/` (fixed-point simulation, scenes, `check`, `solve`, `guide`, MCP) and the player. No dependencies. |
| **Lite**, **Standard** | Editions. In code: `'lite' \| 'standard'`. |
| **backend** | An optional part with its own pinned dependencies, loaded only when a scene asks for it (`backends/rapier`). |

The first draft of this page called the editions Lite, Core and Pro and the shared part "the kernel". "Core" then meant two things and "Pro" read as a price, so the names changed the same day.

## An edition is defined by the machine

Not by a rival engine. Games do not sit on one ladder: a 2D game can have five thousand bodies, a beautiful one can have no physics. So an edition is the answer to one question that can be measured: **what must this game run on, and how big may it be?**

| | Lite | Standard |
|---|---|---|
| Must run on | A machine without WebGPU: an old laptop, a phone browser | An integrated GPU with WebGPU, at 60 fps |
| Dependencies | None | Pinned backends |
| For | 2D games and simple 3D | Most games |

Other engines are the bar **row by row** in [`PARITY.md`](PARITY.md): each feature is held against whichever engine does it best. Godot for 2D and for being light; Unity for phones, low-end hardware, entity counts and platform reach.

## Axes

Inside the engine a game is measured on four axes, and its edition is the highest of them.

| Axis | Lite | Standard |
|---|---|---|
| Drawing | Canvas 2D; boxes and OBJ meshes with one shadowed sun, on WebGL2 and WebGPU | WebGPU: glTF, PBR, many lights, skeletal animation |
| Physics | The fixed-point box core | A rigid-body backend (Rapier): shapes, joints |
| World | Levels; thousands of entities | Navigation; a hundred thousand entities |
| Network | None | Sessions built on replay and rollback |

`check` reports each axis and the lines that set it (`physics standard: physics=rapier (line 1)`, one line per axis above Lite). The axes are why the two names are presets and not walls: a game that is Lite in drawing and Standard in physics ships the Lite renderer and the physics backend, nothing else.

**Built (2026-11-26):** `check` does this for one scene or a folder, and `--edition` is the ceiling (error K140). A component names its axis and edition where it is defined (`defineComponent` in `src/world.ts`); features of a value or of a combination are listed in `src/edition.ts`. What sets an axis today: `physics=rapier`, `rigid`, `impulse`, `force` (physics); a glTF mesh, `quat`, and `rot` in a scene drawn in 3D (drawing, because the WebGL2 renderer does not turn boxes). Nothing set the world or network axis then; since then `nav` sets world and `players=` sets network. `build` ships parts by what the game folder holds (the renderers if anything has `eye`, the glTF reader if there is a model file, samples and music if anything has `sound`, a backend if a scene names it), and the engine bytes of a built game are held to a budget in `tests/edition.test.ts`.

What is the same in both: the scene text, the simulation rules, determinism, `check`, `solve`, `look`, `guide`, MCP, and the rule that a feature counts only when a check guards it. **An edition never changes how much the agent can do, only how much the game can show and simulate.**

## Rules

These exist so that two editions do not become two incompatible engines, which is what happened to Unity's render pipelines.

1. **Each edition contains the one below it.** A Lite game is a Standard game. Moving up changes nothing in the game's files.
2. **The same input gives the same state hash in every edition.**
3. **The edition is worked out, not declared.** `check` reports it per axis. A ceiling can be given (`--edition lite`); a feature above it is then an error with a code.
4. **A game ships only what it uses.** `build` already copies the Rapier backend only for scenes that name it. The same rule extends to renderer features and loaders.
5. **Each edition has budgets** (below).
6. **Lite features draw on both renderers. Standard features need WebGPU.** The frozen WebGL2 renderer is Lite's renderer for machines without WebGPU.
7. **Both editions are open under one license.** The names are sizes, not prices.

## What closes an edition's gate

Four things, the same four for each edition. A feature list alone does not close a gate.

1. **Rows.** The scoreboard rows of that edition are gated.
2. **Budgets.** Numbers are set from the first measurement, then only tightened on purpose.

   | Budget | Checked where |
   |---|---|
   | Exported bytes of the engine for a game of that edition | CI (bytes do not jitter) |
   | Memory after loading the proof game | Reference machine |
   | Time from opening the page to the first frame | Reference machine |
   | Allocation per tick in the simulation path. Lite: no more than what is measured today. Standard: none | CI (`tests/alloc.test.ts`, a ceiling); reference machine for the figures |

   The allocation budget changed on 2026-11-27. What it protects is frame time without pauses for garbage collection. Lite's proof game allocated 5 to 11 KB per tick when this was decided and its frame time showed no such pause ([`FPS.md`](../proof/lite/FPS.md)), so Lite only keeps that number from growing. It has to reach none where it can hurt: Standard's hundred thousand entities. For Lite the budget that is still unmeasured and matters is the time to the first frame on its reference phone.

3. **A proof game.** One game per edition, built by an agent from a written spec, running at 60 fps on that edition's reference machine, by [`bench/PROTOCOL.md`](../bench/PROTOCOL.md). The spec, the game and the measurement are in the repository.

   | Edition | Reference machine | Proof game |
   |---|---|---|
   | Lite | The reference PC with WebGPU turned off; one real phone (the owner's own, in its default browser) | Gem Vault, a top-down game of three levels: [`proof/lite`](../proof/lite). Built once by an agent. On the PC: far above 60 fps, with the GPU and without ([`FPS.md`](../proof/lite/FPS.md)). On a phone: not measured |
   | Standard | The reference PC (integrated GPU) | A third-person 3D collect-and-platform game: a glTF character with animation made in another tool, lighting, rigid crates that can be pushed, one enemy that finds its way and chases, three levels. Not built |

   Chosen on 2026-11-28 (the owner's decisions as relayed by another session): the reference phone and the two proof games above (H3's rolling ball is a held-out spec and is not used), and for the Lite gate three demos of `godot-demo-projects`: 2D Platformer, Dodge the Creeps, 2D Role Playing Game. Read on 2026-12-05 ([`DEMOS.md`](DEMOS.md)): all three exist as named, their code is MIT, and their assets are not to be copied; make new assets.

4. **Agent cost.** For the proof game: tokens used, time taken, failures the agent repaired without a person, and whether it finished. The same spec is then built with an agent on the engine that is the bar. This is the number Kiln exists for, and it is reported before any graphics number.

### Winning, not only matching

Planned 2026-11-27. **State on 2026-11-28:** the spread is measured ([`proof/compare/SPREAD.md`](../proof/compare/SPREAD.md)), two of the three held-out specs have been run ([H2](../proof/compare/RESULT-H2.md), [H3](../proof/compare/RESULT-H3.md)), the third has not, and no screen check has been judged, so there is no verdict. The four things above show that an edition is as good as its bar. A gate also asks that building with Kiln costs an agent less. The one comparison made so far ([`proof/lite/COMPARE.md`](../proof/lite/COMPARE.md)) does not show that: before its fixes Kiln cost the same $0.73 as Godot, and the cheaper second run was on a spec the engine had just been fixed for. So:

- **Runs are isolated.** An empty settings folder, a pinned engine commit, the same model, tools and starting folder for every run. Time is recorded in two parts: waiting for the model, and inside tools.
- **A spec carries its own pass checks**, written before any run and independent of the engine: given this input, the screen shows that. The same checks judge every game built from the spec.
- **A spec the engine was changed for does not count.** It is a development spec; Gem Vault is one. A counted spec is held out: it is run for the first time on a pinned commit, and a rerun after a fix is not counted.
- **Held-out specs of the first comparison:** a room puzzle with flipped gravity, taken from a public list of game challenges; a task that changes and repairs an existing game; a small 3D game with physics, because the claim has to hold above Lite as well.
- **Three setups:** Kiln with file tools and its MCP server; the other engine with file tools and its own command; the other engine with the best agent tooling there is for it. Kiln has to beat the better of the other two.
- **Fixed for every run** (settled by the owner, 2026-11-27): one model and one version of the agent program, an empty `game/` folder, the same spec text, sound files and prompt except for the engine's name. A price ceiling and a clock ceiling per run; reaching either is a game that did not pass. A failure of the infrastructure is recorded and the run repeated; a failure caused by the engine counts. Runs go one after another, engines taking turns.
- **Passing** means every pass check holds on the game exactly as the agent left it. A person judges on the screen with the keyboard, in each engine's ordinary way of running a game, and records it.
- **The spread comes first.** The development spec is run on each engine. Three runs per setup for a held-out spec; five if the spread showed the dearest run at more than twice the cheapest.
- **Who wins a spec:** the side that passes at least two more times. Otherwise the side whose passing runs are all cheaper than every passing run of the other (API price, cached reads priced as cached). If the prices overlap, the same rule on time waiting for the model. If that overlaps too, no difference.
- **Who wins the comparison:** two specs of three won and none lost.
- **Frame rate and size decide nothing for Lite.** They are recorded, but a 2D game of this size is not expected to separate the engines (Godot's frame rate and exported size have not been measured). From Standard on they are winning conditions: same scene and settings by [`bench/PROTOCOL.md`](../bench/PROTOCOL.md), and compressed size and time to first frame.

## Where the line falls today

Measured on the working tree of 2026-11-26:

| Part | Size |
|---|---|
| `src/` (core and tools) | 146 KB of source |
| `web/` (player, both renderers, glTF reader) | 75 KB of source |
| Rapier deterministic build, the file a game ships | 4,372 KB |

So today the choice of edition is, in bytes, the choice of whether Rapier is present: it is twenty times the rest. `build` leaves it out of games that do not use it, and since 2026-11-26 also the renderers and the glTF reader.

Engine bytes in a built game, as shipped. Since 2026-11-27 `build` squeezes engine files (`src/squeeze.ts`: comments, indentation, blank lines and the spaces stripped types leave are removed; names are not shortened, nothing is compressed). The budgets were tightened in the same change; the 2D one keeps about 11,000 bytes for the Lite rows still to come.

| Game | Engine bytes | Budget | Before squeezing (first measured → last) |
|---|---|---|---|
| 2D, Lite | 61,108 (63,997 with sprite animation and state between levels) | 72,000 | 90,703 → 93,775, budget 94,000 |
| 3D with boxes and OBJ meshes, Lite (both renderers) | 90,484 | 102,000 | 128,480, budget 133,000 |
| Everything: glTF and Rapier, Standard | 4,491,655 | 4,630,000 | 4,537,594, budget 4,680,000 |

Since then the 2D Lite game has grown to 67,497 bytes with gamepad, audio and UI (budgets unchanged).

2026-11-28: rules as scene lines, the screen layer over 3D and new physics fields took 2D Lite to 72,576 and 3D Lite to 107,862, and the budgets were raised to 78,000 and 109,000. The same day two changes gave it back: `timer`, `when` and `reset:` became the part `rules` (`src/rules.ts`, 2,468 bytes, shipped only by a game that names one), and `build` leaves out of `world.ts` the sentence that says what each component is for, which only `guide` reads. Measured now: 2D Lite 67,556, 3D Lite 102,842, 2D with particles and sound 71,093. Budgets are 72,000 and 104,000 again. A body's `step` (walking up stairs) then added about 930 bytes to every build: 68,490 / 103,776 / 72,027, and the 2D budget is 73,000. Circles (`round`) are a part of about 1,900 bytes that only games with something round ship; what every build carries of them is about 750 bytes: 69,248 / 104,534 / 72,785, budgets 74,000 and 105,000.

2026-12-03: the 3D camera (`eye turn= drag= wall=`), the arrow keys going by a turned view and the fog distance (`sky fog=`) cost about 1,300 bytes in a 3D build: about 1,040 in the view and the two shaders, 166 in the player (every build), 90 for the field definitions (every build). About 700 came back from the 3D files, where the two renderers each worked out the frame's camera, sun box and view matrix and fitted the canvas (now one function each in `web/mesh.ts`), the view worked out an entity's middle twice, and the WebGL2 renderer looked up its uniforms the long way. Measured on top of the same day's other changes (`build` leaving out what only `play` runs, and the outline work in `sim.ts`): 2D Lite 74,418 (gzip 26,165), 3D Lite 108,930 (gzip 38,585), 2D with particles 77,955. The budgets stay at 78,000 and 109,000 (transfer 27,000 and 39,000). What is left is 70 bytes in 3D and 45 in 2D with particles: the next feature in either has to be a part, or to give bytes back first.

Existing features by edition (2026-12-04; `check` decides it for a game, and 26 of the 38 examples are Lite, `tests/edition.test.ts`):

- **Lite**: everything gated in the 2D table of [`PARITY.md`](PARITY.md) (sprites and sprite animation, tile maps with per-tile art, boxes, circles and polygons, stairs and slopes, rotation in 2D and solids met as turned, particles, sound, labels and buttons, keyboard, touch and gamepad, state carried between levels), boxes and OBJ meshes in 3D with one shadowed sun, the turned and dragged camera and fog, both renderers, the fixed-point box core, web export, and every agent tool.
- **Standard**: `physics=rapier` and everything under `rigid` (five shapes and six joints), glTF with skins and clips, PBR materials, point lights, 3D rotation by quaternion and `rot` in 3D, `nav` (world axis), `players=` (network axis).

Where each gate stands, condition by condition, is in [`PARITY.md`](PARITY.md), "Gates"; the order of the work that is left is [`ROADMAP.md`](../ROADMAP.md).

## What each weakness of the other engines asks of Kiln

The last column is the present state, not the hope.

| Weakness | Kiln's answer | State |
|---|---|---|
| Unity, Godot: not built for agents | The core | Gated. Agents have built games with it; not yet shown to be cheaper than another engine, and on the 3D spec (H3) it cost more |
| Unity: garbage collection pauses | **Kiln runs on JavaScript and has the same problem.** Answer: the allocation budget above | about 1 byte on a tick that changes nothing, and nothing per entity up to 100,000 (it was 5 to 11 KB a tick); a test holds a ceiling. Physics, navigation and network play still allocate |
| Unity: GameObject and ECS side by side | One entity model. A second is never added | True today |
| Unity: recompile and domain reload | State is text; reloading is parsing | True today |
| Unity: three render pipelines | Rules 1, 2 and 6 | WebGL2 already cannot draw two of the 3D examples; rule 6 makes that a stated boundary instead of a gap |
| Unity: package versions | Core has no dependencies; backends are pinned with a lockfile | True today |
| Unity: licence trust | Rule 7; the licence question is settled before outside contributions | Settled on 2026-12-02: MIT or Apache-2.0, at the user's option ([`LICENSE`](../LICENSE)) |
| Godot: consoles | Needs platform contracts; also needs a runtime that is not a browser | Not started |
| Godot: C# limits per platform | One script language everywhere | True today |
| Godot: small ecosystem | Code cannot fix this. Games made by people outside the project are the measure | None |

## Where the plan is in tension with itself

- **Determinism against parallelism.** Every edition promises a deterministic simulation; Standard promises parallel work. The Rapier build Kiln uses runs on one thread, and its documentation is remembered as saying the deterministic mode excludes threads and SIMD (to be confirmed before relying on it). Parallel simulation is accepted only with a check that it reaches the same hash as the serial run. Parallel work that does not touch state (drawing, loading, search) is free of this.
- **Lite first, but Standard work already exists.** Rapier, glTF and PBR are built and gated. They stay. "Lite first" means the Lite gate is the next one to close.
- **Rigid bodies in 2D.** Godot 2D has them. Any solver is megabytes. With axes this is no longer a wall: a 2D game with rigid bodies is Lite in drawing and Standard in physics, and ships exactly that.
- **Phones.** Lite names a phone as a reference machine. Nothing has ever been run on one.

## Order of work

1. **Draw the line in code.** Each component and scene feature names its axis and edition; `check` reports per axis and why; `--edition` ceiling; the byte budget in CI; every example replayed under each edition to one hash.
2. **Prove the core with a real agent.** Write the Lite proof game's spec, connect an agent over MCP, build it to the end, record the agent cost. Every edition rests on this. Run once (2026-11-26, [`proof/lite/RUN.md`](../proof/lite/RUN.md)): finished without a person. Since then ([`proof/lite/COMPARE.md`](../proof/lite/COMPARE.md)): what the run showed `solve` cannot do is fixed, a second run met no failure it had to repair, and the same spec was built once on Godot. Still open: repeats, so that the spread between runs is known.
3. **The first comparison** (moved ahead of the rest of Lite on 2026-11-27), by the rules under "Winning, not only matching": isolation and the pass checks, the spread, then the held-out specs. All three held-out specs have been run; the screen checks are left.
4. **Close the Lite gate**: sprite animation, per-tile art, audio, UI, gamepad, state between levels (all done); the three Godot demos (named 2026-11-28: read them for their licences and the rows they use, then rebuild them); the scoreboard's edition column and its count of rows gated in part (done); the remaining budgets; a run on a phone. Tools for the person who supervises start here: a before-and-after view of a change, stepping through a replay, looking into a scene (all three done, reading only: `play`).
5. **Close the Standard gate**: glTF from other tools, animation and skins, lights, shapes and joints, navigation, networking, a hundred thousand entities with no allocation per tick, a desktop executable; its proof game and agent cost.

(The runtime spike and Ultra were steps 4 and 7 until 2026-12-02; both were removed from the plan.)

Beside these: the licence (settled 2026-12-02), then a way in for contributors (README, `ROADMAP.md`, `CONTRIBUTING.md`, issue forms, good first issues, KilnBench: 2026-12-04), an install in one line and a first tutorial, then one person outside the project building a game without help. Nothing is said in public about cost until the held-out comparison has a result.

The study of Godot and Unity feeds the steps above as each is reached. Godot's code is MIT. Unity's sources are under a licence that does not allow copying into a public project; only structure, behaviour and numbers are taken from it, and the licence is read before starting.

2026-11-30: slopes (`poly`), bouncing (`bounce`) and staying on the ground going down (`body step`). The outlines live in the part `round` (`src/round.ts`, now about 5,850 bytes; a game with neither `round` nor `poly` does not carry it). What every build carries is the places `sim.ts` calls it from, `bounce` for boxes and the snap down: measured 69,685 (2D) and 104,971 (3D) against budgets of 74,000 and 105,000, after the sweeps of crates, nudged movers and climbing were made one function. That left the 3D budget 29 bytes. The same day the comments inside the shader texts of `web/gpu.ts` and `web/gl.ts` moved out of the text (a build ships a template as written, comments and all): 3D Lite is 104,116 with the many-entity work in (kept columns of components, about 400 bytes), 2D Lite 70,165. `build` brings the part for `round` only; a game with `poly` and nothing round needs `poly` added to that test in `src/build.ts` (queued).

2026-11-30, later: `build` brings the part for `poly` too, and the 2D player draws a `poly` as its polygon (with its glyph in the middle of its corners). That is 319 bytes in every build: 70,484 (2D), 104,435 (3D), 74,021 (2D with particles), and the 2D budget is 74,500. A box is still drawn with `fillRect`; drawing it on the same path as circles and polygons would have saved 33 bytes, but it is not drawn pixel for pixel the same, and every 2D reference picture moved by up to 0.9%. The 3D view still draws both outlines as boxes.

2026-12-01: polygons that move, going on along a slanted wall, `friction`, a solid met as its `rot` turns it (`poly turned`) and the meshes the 3D view draws outlines with. Nearly all of it is in the part `round` (`src/round.ts`, 5,851 -> 15,041 bytes), which only a game with `round` or `poly` carries; `poly turned` is named by `poly`, so the build's test for the part did not change. What every build carries is 354 bytes in 2D and 396 in 3D: `friction` (the component and the few lines that slow a mover), what a body rides when that is a slope, the box a turned solid has in the index, and the places the part is called from; against that, the choice of outline for each stop moved out of `sim.ts` into the part. Measured 70,838 (2D), 104,831 (3D), 74,375 (2D with particles) against 74,500 and 105,000: no budget was raised. `friction` is a component of the topic `shapes` and not a field of `body`, because the core guide has room for 27 more characters before a script's component (as in `examples/patrol.ts`) takes it past 6,000.

2026-12-02: merging the `set` work (changing a value at a tick, also from the `play` panel) puts the player's hook for it in every 2D build: 146 bytes, though only `play` sets it. Measured 74,521 (2D with particles) and 104,977 (3D): the 2D budget is 75,000, the 3D one stays. Leaving the hook out of a built game would get the bytes back; `build` does not drop code by the `built` flag today.

2026-12-02, later: the faults the audit of 2026-12-01 found in the simulation. Every build carries what fixed them, about 3,060 bytes in 2D and 3,240 in 3D: solids that move go first each tick, carry what stands on them up and down and push what they come into, and a mover that starts a tick inside a solid is held by it unless it is on its way out (lifts that can be walked and jumped on); a blocked pacer turns back; walking two ways at once is not faster; `face`, which turns a 3D character where it goes and picks its clip (`src/sim.ts` +2,230 in all); `like` and the check of `plane` (`src/scene.ts` +614); a scene and its expectations read together, so one failure names the errors of both (`src/run.ts` +545); `sky` in both renderers (about 180). Measured 74,045 (2D, gzip 26,075), 108,218 (3D, gzip 38,233) and 77,582 (2D with particles): the budgets are 78,000 and 109,000, and 27,000 for the 2D transfer. `nav` (+853) and the rigid part (+396) grew too; only games that name them carry those. Nothing was made a part to give bytes back: each of these is a few lines inside the step, and a build that left one out would run the same scene differently.

2026-12-03: `build` leaves out what only `play` runs. The player marks it `/*play*/ ... /*/play*/` (the hook for `set` changes, the call to the panel after each draw, and loading the panel), and `build` drops each marked span before it squeezes the file (a mark left open is an error). A built game never had the panel, so it plays the same. That is 284 bytes back in every build: measured 73,761 (2D, gzip 25,979), 107,934 (3D, gzip 38,137) and 77,298 (2D with particles), against 74,045 / 108,218 / 77,582 before. The budgets stay 78,000 and 109,000.

2026-12-03: the shapes the outline work had left. Nearly all of it is in the part `round` (`src/round.ts`), which only a game that names `round` or `poly` ships: polygons that bend inwards, a box met as a quaternion turns it, triggers that stand turned, solids of any outline that push, a spinning platform that takes its rider round. The part went from 14,772 to 23,844 bytes. What every build carries is the three places `src/sim.ts` asks the part: 227 bytes on its own. The same day's fixes to lifts (a body that begins on a sinking lift rides it from the first tick; what a lift would put back into a roof stays under it) are in every build as well, and the two together are 582 bytes on top of the build above. Measured with all of it 74,343 (2D, gzip 26,161), 108,516 (3D, gzip 38,319) and 77,880 (2D with particles); the budgets stay 78,000, 109,000 and 27,000 for the 2D transfer. The rigid part (only with `physics=rapier`) went from 11,940 to 12,385 bytes for the hulls of a `poly`.

2026-12-03, the two merged: the camera and fog build (measured above before the shapes work was in main) and the shapes build together came to 74,599 (2D), 109,111 (3D) and 78,136 (2D with particles), 111 and 136 bytes over the two budgets. What came back changes no line a game runs: a built file with its brackets and spaces taken out is the same text as before, but for the one function below. A cast written in brackets, `(p.y as number)`, stays in a built file as `(p.y )` (`build` strips types and squeezes spaces; it does not move a token), and `src/sim.ts` had 110 casts. `src/sim.ts`, `src/scene.ts` and `web/view3.ts` now read a component as `Vals` (`src/world.ts`: a type, no bytes), so those lines carry no cast: 186 bytes in the step, 58 in the scene reader, 18 in the 3D view. The step also asked for the tick's share of a per-second amount in 17 places, each with the tick and the rate after it; they go through one function, `part`, set once a tick after the scripts' hooks: 119 bytes. Measured 74,236 (2D, gzip 26,202), 108,730 (3D, gzip 38,616) and 77,773 (2D with particles, gzip 27,935); the budgets stay 78,000, 109,000, and 27,000 and 39,000 for the transfer. What is left is 270 bytes in 3D and 227 in 2D with particles. Not done, because `src/squeeze.ts` is another model's file: a type taken off a parameter leaves a space before the `,` or `)` after it, 386 such spaces in the 2D build and 504 in the 3D one (counted in the built files), and the squeezer could drop them.

2026-12-03, PR #26 merged on top: that branch had its own way of leaving out what only `play` uses (a line that ends in `// dev only`, 261 bytes); the player now keeps main's `/*play*/ ... /*/play*/` marks, and `build` drops both marks in one pass, the line form only for the two lines `src/scene.ts` keeps for lint (what the prefab warnings of `check` read), until that file is marked the same way. Measured 74,234 (2D, gzip 26,210), 108,728 (3D, gzip 38,624) and 77,771 (2D with particles, gzip 27,943): 2 bytes under the build above, and the budgets stay.

2026-12-03, later: a moving solid is stopped by what it cannot push out of its way (it goes back to where the two touch and loses its speed that way; a pacer turns back). For a box that is a few lines where the step of `src/sim.ts` pushes, with the `pace` of each moved solid kept beside it; for any other outline it is in the part `round`. Every build carries 100 bytes more for it: the push itself is written shorter (one signed distance in place of a way and a depth) and the list of moved solids is filled with `push`, which paid for more than half of the rule. Measured 74,334 (2D, gzip 26,246), 108,828 (3D, gzip 38,660) and 77,871 (2D with particles, gzip 27,979); the budgets stay 78,000, 109,000, and 27,000 and 39,000 for the transfer. What is left is 172 bytes in 3D and 129 in 2D with particles.
2026-12-03, later: a solid with `poly turned` that moves or keeps turning is turned for rigid bodies every tick (before, it stood at its first angle there). Only a game with rigid bodies ships it: `src/rigid.ts` 12,385 -> 12,781 bytes built, the Rapier backend 8,524 -> 8,586. What every build carries did not change.

2026-12-03, PR #37 (BORROW 3, 4, 24 to 28: the solid index kept across ticks, the trigger grid, the tick's phases for `profile`, solids and movers that stand turned, sweeping, culling and drawing between ticks in 2D and 3D, the right stick, the frame time split): the budgets were raised to what was measured. Against main before it (74,234 / 108,996 / 77,771 with particles, gzip 26,210 / 38,744), every build carries `src/sim.js` +3,810 (the index that stands from tick to tick and is told what moved, the trigger grid, the hooks `round` is asked through for turned movers and sweeps, the marks of the tick's phases) and `web/player.js` +1,301 (the tick's share for drawing between ticks, the right stick, the frame time split); a 3D build also `web/view3.js` +2,673, `web/gpu.js` +685, `web/mesh.js` +610 and `web/gl.js` +224 (culling against the view and the sun's box, the eased place and turn of each thing, and a box each thing keeps so that WebGPU uploads nothing while nothing changed: 1,634 of the 3D bytes, which took the page thread's time for a frame of 10,310 boxes from 1.3 to 0.2 ms and its upload from 824,800 bytes to none, `bench/draw3d.ts`). Measured 79,325 (2D, gzip 27,771), 118,279 (3D, gzip 41,940) and 82,830 (2D with particles, gzip 29,487). Each of these runs inside the step or the frame of every game that has the feature's component, and leaving one out would change how a scene runs or looks, so none was made a part. Budgets: 85,000 (2D, with particles; `tests/proof.test.ts` too), 122,000 (3D), transfer 29,000 and 43,000.

2026-12-04 (BORROW 46 to 49, the index that looks only at what a step moves, a mover turned any way met as it stands): against main before it (79,325 / 118,279 / 82,830 with particles, gzip 27,771 / 41,940 / 29,487), every build carries `src/sim.js` +655 (the list of what a step can move by itself and when it was made, the test that keeps the index to that list while the world counts no change and no script runs, `ask` registering each question for the check) and `web/player.js` +18 (the frame loop asks the 3D view to keep its picture); a 3D build also `web/view3.js` +348 (what the renderer is handed, held against the last frame's) and `web/gl.js` +1,154 (boxes drawn as instances, uploaded only on a frame where something changed). The cache check (`probe.check`) and its tests of every answer and index are `/*play*/` and not in a built game; the 3D sweep of a turned mover is in the part `round` and only games with `round` or `poly` ship it. Measured 79,998 (2D, gzip 27,976), 120,454 (3D, gzip 42,737) and 83,503 (2D with particles, gzip 29,692; only its bytes have a budget). The budgets stay: 85,000, 122,000, transfer 29,000 and 43,000. What is left is 1,546 bytes in 3D and 263 bytes of 3D transfer.

2026-12-08 (N8): a scene may begin with `kiln N` and a script may say `export const api = N`. Every build reads both, so a game written for an older grammar or API is brought up to the current one in the browser as it is headless, and one written for a newer engine says so instead of running wrong. That is about 1,780 bytes in every build (762 gzip): `src/scene.ts` (the `kiln` line, the steps from an older grammar), `src/api.ts` (the API a script asked for) and the player's call to it. `kiln migrate`, which rewrites a scene, is marked `/*play*/` and not shipped. Measured 82,573 (2D, gzip 28,999), 123,029 (3D, gzip 43,760), 86,078 (2D with particles), against 80,793 / 121,249 / 84,298 before; 3D Lite had 2 bytes of its transfer budget left. The budgets are 86,100 and 123,100, and 43,800 for the 3D transfer; the 2D transfer budget stays 29,000 with 1 byte left. The steps themselves are empty today (one grammar, one API), so the next change of grammar adds its step to every build too.

2026-12-08 (N10): a 3D build's WebGPU renderer now picks its resolution and shadow map size from the GPU's clock (`tune` and `STEPS` in `web/mesh.ts`), so a built game asks for `timestamp-query` and reads it back, which before only `play` did. That is 2,111 bytes (787 gzip) in 3D builds only: `web/mesh.ts` 797 (333), `web/gpu.ts` 1,292 (447), `web/view3.ts` 22 (8). Measured 125,140 (3D, gzip 44,547); 2D Lite unchanged at 82,573 (gzip 28,999). The 3D budgets are 125,200 and 44,600 for the transfer.

2026-12-08 (BORROW 40, render graph in the WebGPU renderer): `web/gpu.ts` now runs its shadow and main passes from a plan made by `web/graph.ts` (`plan`): the pass order, and one texture per slot, kept in a pool while a quality step or the canvas size leaves its kind unchanged; the main pass's bind group is made again when the shadow slot's texture changes. A 3D build therefore ships `web/graph.js` (1,796 bytes, 739 gzip on its own) and `web/gpu.js` grows 443. Measured 127,379 (3D, gzip 45,538), against 125,140 / 44,547 before; 2D Lite unchanged. The 3D budgets are 127,400 and 45,600 for the transfer.

2026-12-08 (BORROW 8, first half: tone mapping): the WebGPU renderer's metallic-roughness shading ends in Khronos PBR Neutral tone mapping instead of cutting light at 1, which is 327 bytes of shader text in `web/gpu.js` (3D builds only). Measured 127,706 (3D, gzip 45,670), against 127,379 / 45,538 before. The 3D budgets are 127,800 and 45,700 for the transfer.

2026-12-08 (BORROW 8, second half: environment light): `sky env=FILE` names a PNG made by `scripts/envmap.ts`, and the WebGPU renderer lights metallic-roughness materials from it (split sum: rows filtered for each roughness, Karis's fit for the rest). Every build carries the new `env` field of `sky` in `src/world.js` (21 bytes, 3 gzip), which takes 2D Lite to 82,594 (gzip 29,002) against a transfer budget of 29,000 that had 1 byte left: that budget is now 29,050. A 3D build also carries the shader and the loader in `web/gpu.js` and `web/view3.js`: 129,758 (gzip 46,223), against 127,706 / 45,670 before. The 3D budgets are 129,800 and 46,300 for the transfer.

2026-12-08 (post effects): `sky bloom=` adds glow, a chain of passes after the main one in the WebGPU renderer's render graph (light above 1 at half size, three levels down and back up, then tone mapping into the frame). The chain is the part `post` (`web/post.js`, 4,936 bytes), which `build` ships only to a game whose scene's sky has `bloom=` or whose script names it. What every 3D build carries is the renderer's hook for it, 948 bytes (369 gzip): its main pipeline now has an explicit bind group layout, which the linear-light pipeline of the part shares (WebGPU does not let a pipeline share the layout another one made with `'auto'`), and the plan, the main pass's target and clear color, and the pass loop ask the part when it is loaded (`web/gpu.js` +729); `web/view3.js` +192 loads the part; `web/gl.js` +6 hands WebGL2 four of the sky's numbers; `sky bloom` in `src/world.js` +21 is in every build (2D Lite 82,615, gzip 29,010; 2D with particles 86,120, over its budget of 86,100 by 20, so that budget is 86,200). Measured 130,706 (3D, gzip 46,592), against 129,758 / 46,223 before; `glow3d` with its model is 154,487. The 3D budgets are 130,800 and 46,600 for the transfer.

2026-12-08 (the environment map as the backdrop): with `sky env=FILE` the WebGPU renderer draws the map where nothing else was drawn, instead of the sky color. The shader and its pipelines are the part `env` (`web/sky.js`, 1,605 bytes), which `build` ships only to a game whose sky names a map (or whose script names `env`); `web/gpu.js` loads it with the map. What every 3D build carries is that hook, 145 bytes: 130,851 (3D, gzip 46,645), against 130,706 / 46,592 before. The 3D budgets are 130,900 and 46,700 for the transfer.

2026-12-08 (ambient occlusion): `sky ao=N` darkens where surfaces close a point in, from the main pass's depth (two more passes at half size in the part `post`, `web/post.js` 4,936 -> 8,639 bytes, shipped only to a game whose sky has `ao=` or `bloom=`, or whose script names either). What every 3D build carries: `web/view3.js` +24 (loads the part for either effect, hands the renderer a sixth sky number); `web/gpu.js` -18 (the plan's key and the pass loop ask the part which effects are on and whether the main pass keeps its depth; every transient texture may now be bound, which drops a test on the sample count); `sky ao` in `src/world.js` +18 is in every build (2D Lite 82,633, gzip 29,013; 2D with particles 86,138). Measured 130,875 (3D, gzip 46,651), against 130,851 / 46,645 before; `nook3d` is 139,514. The budgets stay as they were.

2026-12-08 (temporal upscaling): `sky taa=S` draws the main pass at S of the pixels each way (times the graphics step's own share) with its samples moved within their texel each frame, and rebuilds the whole frame from the frames before, reprojected from depth (a third chain in the part `post`, `web/post.js` 8,639 -> 13,415 bytes, shipped only to a game whose sky has `bloom=`, `ao=` or `taa=`, or whose script names one). What every 3D build carries: `web/gpu.js` +94 (the canvas takes all the page's pixels while the part draws a share, the part reads the camera from the frame's numbers, a picture is drawn as many frames as the part asks so that it does not depend on the frames before, `more` while the picture settles); `web/view3.js` +46 (loads the part for it, a seventh sky number, draws on while the renderer still settles); `sky taa` in `src/world.js` is in every build (2D Lite 82,652, gzip 29,017). Measured 131,034 (3D, gzip 46,707), against 130,875 / 46,651 before; `fence3d` is 144,449. The 3D budgets are 131,100 and 46,800 for the transfer.

2026-12-08 (occlusion of the ambient light only): with `sky ao=` the main pass writes, beside the light, the share of it that is ambient (by luminance, after fog) into a second multisampled one-channel target, and `tone` takes away only the occluded part of that share (`web/post.js` 13,415 -> 14,724). The main pass's color targets now come from the part when it is on, so `web/gpu.js` lost 13 bytes; the backdrop (`web/sky.js`, the part `env`) gives the second target a pipeline that leaves it as cleared. Measured 131,021 (3D, gzip 46,704); `nook3d` is 145,745.

2026-12-08 (cascaded sun shadows): `sky cascades=N` (2 to 4) cuts the view by distance from the eye, out to the fog's reach, into N pieces, each with its own layer of the shadow map fitted to the ball around it (moved by whole texels, so edges do not crawl); the main shader picks the layer by distance. Fitting and the layered shadow pass are the part `cascade` (`web/cascade.js`, 2,507 bytes; shipped only to a game whose sky has `cascades=` above 1, or whose script names it). What every 3D build carries: the main shader's choice of layer, the frame's four sun matrices and their ends, the shadow map as a layered texture and the hook that loads the part: 131,203 -> 132,502 bytes (gzip 46,754 -> 47,216). Budgets 132,600 and 47,300.

2026-12-08 (clustered lighting): `sky lamps=N` (up to 1,024) lights with that many lamps, the nearest what the camera looks at, instead of the 32 the frame's uniform buffer holds. The view is cut into 16 x 9 x 24 cells (slices of distance from the eye, nearer ones thinner, out to the fog's reach), each lamp is put on the CPU in every cell the box round its reach overlaps, and the main shader adds only the lamps of a pixel's cell, read from storage buffers. The binning and the clustered shader are the part `cluster` (`web/cluster.js`, 4,886 bytes; shipped only to a game whose sky has `lamps=` above 0, or whose script names it); post effects make their pipelines from the clustered shader when both are on. What every 3D build carries: the hook that loads the part and the main pass's call to it, `web/gpu.js` and `web/view3.js` (the three part loads are now one helper). The same change has `build` take the indentation out of the renderers' shaders (`src/squeeze.ts`: a template after the comment `shader`), which more than pays for it: `web/gpu.js` 25,839 -> 25,735, `web/gl.js` 6,586 -> 6,538; 3D 132,502 -> 132,388 bytes (gzip 47,216 -> 47,247). The field `sky lamps` is in every build: 2D with particles 86,204, budget 86,300.

2026-12-08 (GPU culling): `sky cull=1` sends every box's instance once, when the boxes change, and a compute pass picks each frame the ones the camera sees and the ones the sun's maps take, in the order of the boxes (count each chunk of up to 256 instances, add up each mesh's chunks, place each instance), writing the counts into indirect draws; a mesh's list is bound at its offset, so `indirect-first-instance` is not needed. The pictures are those of culling on the CPU, to the pixel. While temporal upscaling is on (it numbers the instances itself) the renderer culls on the CPU. A frame in which a box changed still puts every box's instance in the array on the CPU, but only the run that differs from what was sent goes to the GPU. The tables and the shader are the part `cull` (`web/cull.js`, 6,429 bytes; shipped only to a game whose sky has `cull=` above 0, or whose script names it). What every 3D build carries: the hook in `web/gpu.js` and the part load in `web/view3.js`, 243 bytes (gzip 149). The same change has `build` take out a space that has punctuation on one side wherever no token needs it (`src/squeeze.ts`: `x = f(a, b) => {` becomes `x=f(a,b)=>{`; not between `+ +`, `- -`, `< !`, `- >`, nor next to `/`, nor before a `.` after a number), which pays for it many times over: 2D 82,699 -> 72,517 bytes (gzip 29,025 -> 27,731), 2D with particles 86,204 -> 75,584, 3D 132,388 -> 117,609 (gzip 47,247 -> 45,425), Standard 4,630,374 -> 4,605,452. The budgets stay.

2026-12-08 (offline levels of detail): `sky lod=N` draws a glTF model far from the camera from a simplified copy whose surface stays within N pixels of the full one. The copies (a half, a quarter, an eighth of the triangles, while that saves a fifth and stays under a tenth of the model's largest side) are made under Node by `src/lod.ts` and never shipped as code: `play` and `look` make a model's `NAME.glb.lod` when the page asks for it, `build` writes it beside the model when some scene's sky has `lod=` (the "part" `lod`, which is no module). The file holds only the numbers of the full model's corners each level keeps (rock.glb, 121,300 bytes: its `.lod` is 52,452). A box takes the level whose band its squared distance is in (the CPU, or the GPU culling pass by the same sum: the same pictures). What every 3D build carries: the bands on the renderer's meshes, the choice in the CPU loop, the re-load of a model when the sky first asks: 3D Lite 117,609 -> 118,130 (gzip 45,425 -> 45,679), 2D 72,517 -> 72,534 (the field). `web/cull.js` 6,429 -> 6,812; the reading of the file is in `web/gltf.js` (the part `gltf`).
