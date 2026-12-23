# Roadmap

Updated 2026-12-04. [`docs/PARITY.md`](docs/PARITY.md) says where every feature stands; this file says what is taken next and when each step counts as done. A step is done when its condition holds in CI or in a file in this repository, not when someone says it is. The step's line then names the pull request that did it.

The next goal is not ten more features. It is a project that someone from outside can join without getting lost: they can see what works, what is missing, what to pick up, and how to show that their change works. The rule of the scoreboard stays: **a feature that can regress without a check failing does not count**, and keeping what works comes before adding what is new.

Kiln has two editions over one core, **Lite** and **Standard** ([`docs/EDITIONS.md`](docs/EDITIONS.md)). Ultra, an Unreal-class edition, was removed on 2026-12-02; what only Unreal has is listed under "Left with Ultra" in the scoreboard; on 2026-12-09 the owner put it back in the goal (below).

**The goal is one document: [`docs/GOAL.ko.md`](docs/GOAL.ko.md) (owner, 2026-12-23, Korean), measured by the six lines in [`docs/PROGRESS.ko.md`](docs/PROGRESS.ko.md).** Where this file sets another goal, including the North Star and "Ambition" below, it is kept as a record.

**North Star (owner, 2026-12-09): an AI-first game engine that surpasses Unreal.** Godot-class is a milestone on the way, not the destination. The rows under "Left with Ultra" in the scoreboard are part of the destination again; which edition each one lands in is decided row by row. See [`docs/AMBITION-2026-12-08.ko.md`](docs/AMBITION-2026-12-08.ko.md).

## Now

| Step | Done when | State |
|---|---|---|
| **A path in for contributors**: README in English and Korean that match the code, this roadmap, [`CONTRIBUTING.md`](CONTRIBUTING.md), issue and pull request templates, good first issues, KilnBench v0.1 | someone outside the project clones, gets `npm test` green, takes a labelled issue and has a pull request merged without having to ask how first | written 2026-12-04, with eleven good first issues (#39 to #49); waiting for the first outside pull request |
| **Outside people can be seen and are not stuck**: a progress page, pull requests sorted by a bot, game entries merged by a bot, an advisory model review on request | the progress page is built daily from the files here and the GitHub API (`scripts/progress.ts`, `scripts/community.ts`); `tests/gallery.test.ts`, `tests/triage.test.ts` and `tests/progress.test.ts` keep the rules | written 2026-12-04; the workflows have not yet run on a real outside pull request |
| **The scoreboard tells the truth**: Ultra gone, every row checked against the tests, counts recounted | `tests/parity.test.ts` fails on a wrong count, a row without an edition, a gated row with no check, or a test file, example, reference image or link that does not exist | done 2026-12-04 |
| **Every example is won by `solve`** | `tests/solveall.test.ts` | done 2026-12-04: 34 of 34, and 35 of 35 with `diamond3d` |
| **KilnBench v0.1**: the same scenes under the same rules on any machine | [`bench/KILNBENCH.md`](bench/KILNBENCH.md) fixes the scenes and rules; `node bench/kilnbench.ts` runs them; `tests/kilnbench.test.ts` keeps the result's form | done 2026-12-04; outside results come in through the "Benchmark result" issue form |
| **The held-out comparison judged** (H1, H2, H3) | each `proof/compare/RESULT-H*.md` carries a verdict by the rules in `docs/EDITIONS.md`, "Winning, not only matching" | runs done; the screen judging is the owner's and has not happened |
| **The three Lite demos read** (2D Platformer, Dodge the Creeps, 2D Role Playing Game from `godot-demo-projects`) | a file lists each demo, where it is, the licence of its code and of its assets, and every scoreboard row it uses; the scoreboard has no `Lite?` row left | done 2026-12-05 (#55): read in [`docs/DEMOS.md`](docs/DEMOS.md); both `Lite?` rows (circles and polygons, particles) are used and are now Lite |

## Next: close the Lite gate

Lite: runs without WebGPU, no dependencies; the bar is Godot for 2D and Unity for phones and low-end machines. The gate's conditions and where each stands are in [`docs/PARITY.md`](docs/PARITY.md), "Gates".

| Step | Done when |
|---|---|
| Rebuild the three Godot 2D demos, with new assets | each is a folder with its scenes and inputs, `solve` wins each level, its hashes are in CI on three OSes, and every scoreboard row it uses is gated in full. The folders, `solve` and the hashes since 2026-12-05 (#55): [`proof/demos`](proof/demos), held by `tests/demos.test.ts` (Dodge the Creeps is solved with 20-tick holds); what each leaves out is in its README. Left: the rows gated in part, the next step |
| Lite rows gated in part that the demos need | each such row's bracket is gone: the missing part is built and tested |
| A phone | the Lite proof game measured on the reference phone by [`bench/PROTOCOL.md`](bench/PROTOCOL.md), with the row "Frame rate on a phone" no longer none |
| Memory and time to the first frame | a limit for each, checked where it can be checked, from the measurement on the reference PC and the phone |
| The Lite agent-cost verdict | the held-out comparison above judged, and its result written into the scoreboard's agent-cost row |

## Later: close the Standard gate

Standard: 60 fps on an integrated GPU with WebGPU; the bar is Godot for 3D and Unity for entity counts and platforms.

| Step | Done when |
|---|---|
| The Standard proof game built by an isolated agent from [`proof/standard/SPEC.md`](proof/standard/SPEC.md), with a character made in another tool | the run is recorded like the Lite one, and the game passes its screen checks |
| 60 fps on the reference PC | measured by the protocol and written down beside the Lite numbers |
| No allocation per tick | `tests/alloc.test.ts` holds a rigid-body scene, a `nav` scene and a network session to zero. Rigid bodies at rest: done 2026-12-05 (#55, `tumble3d` in the test, about 19,000 bytes a tick before and 17 after once V8 has optimized it); a body that keeps moving still costs about 200 bytes a tick inside the Rapier bindings |
| glTF samples held to pictures | the Khronos sample models drawn and compared with reference images like the examples |
| The Standard rows at none: parallel simulation (rigid bodies in 2D gated 2026-12-17, post effects gated in part 2026-12-08) | each row gated, or taken off the scoreboard by the owner with the reason written down |
| KilnBench v0.3 | browser scenes (B3 GPU-heavy: frame time; B1 in a browser: first frame), with the rules for browser, GPU and flags; the same scenes ported to Godot by [`bench/PROTOCOL.md`](bench/PROTOCOL.md) |

## Ambition (added 2026-12-08, revised 2026-12-09)

The owner asked for goals a hundred times larger (after Addy Osmani, "Your Ambition is your Agent's Bottleneck"), then sharpened them: keep the ambition very high, but tell outcomes apart from arbitrary numbers and from implementation choices. Numbers are where an investigation starts, not limits and not pass marks. The goals below are approved; the techniques named in [`docs/AMBITION-2026-12-08.ko.md`](docs/AMBITION-2026-12-08.ko.md) are open investigations, not decided work. No major engine change starts before the cheap experiments have been reported to the owner. What was tried and failed is kept in [`IMPOSSIBLE.md`](IMPOSSIBLE.md).

| Goal (approved) | Open investigation (nothing decided) | Done when |
|---|---|---|
| A. An enormous, coherent, evolving world that spends computation where it matters. World entities, actively simulated entities and rendered entities are measured apart; ten million world entities and more is a long-term stress target, not "all of them at 60 Hz" | which mix of hierarchical simulation, simulation LOD, data-oriented storage, spatial partitioning, SIMD, parallel scheduling and GPU compute; first, what real games need | workload benchmarks (movement, background agents, spatial queries, collision, dense active, mixed) run repeatedly on controlled hardware with memory, allocation, tick time, determinism and scaling; a simulation number is never reported as a frame rate |
| B. Past today's physics limit (about 1,000 rigid bodies in a 60 Hz tick, one run on one laptop) | Rapier further optimised, Jolt and its island-parallel solver, PhysX, GPU-assisted parts, a small in-house solver as an experiment. "Do not write our own solver" is a default that can be reopened, not a decision to write one | the six conditions (static, sleeping, active, contact density, joints, mixed) compared for time, determinism on three OSes and across thread counts, browser support, memory, features and upkeep |
| C. Agents build previously unseen games reliably, at high quality and low cost | an engine regression corpus (started 2026-12-09: 811 made, example and changed scenes held by `tests/corpus.test.ts`), an agent game-building benchmark on unseen specifications, and quality judged independently of the agent that built the game | a pilot within $25 reports cost per successful game, completion rate, failure causes, iterations and independent quality; H1, H2 and H3 are judged on screen by the owner |

## Evolution (added 2026-12-07)

Two next-generation engine specifications were held against the code on 2026-12-07; every item in them is classified, with the file or test behind each verdict, in [`docs/NEXTGEN-2026-12-07.ko.md`](docs/NEXTGEN-2026-12-07.ko.md). Most of what they ask for first (a symbol index, tests chosen by what a change reaches, structured errors, state hashes on three OSes, KilnBench, a headless deterministic runtime, rollback netcode, a profiler) Kiln already has. What it lacks is below. These steps can run beside the gates above; each one is done only when its condition holds in CI or in a file here.

**Proof first.** Nothing here costs an agent run.

| Step | Done when |
|---|---|
| N1. One evidence record per run | a CI run leaves one `evidence.json` (commit, hash comparison, image differences, test counts, KilnBench counts, build bytes and manifest hash, and a cell for each of the eight release checks); `kiln evidence A B` says in a few lines what changed between two records; a test holds the format. **Done 2026-12-07 (#65)** but for the manifest hash (null until N4); the pictures are a second record, from the `images` workflow |
| N2. `apply` with preview, keep-if-passing and undo | `preview=true` writes nothing and returns the diff with the check and test verdict worked out on a copy; `keep=pass` leaves the files as they were when the test fails; `undo` restores what the last `apply` replaced; a test for each, byte for byte. **Done 2026-12-07 (#66)**: `tests/applyundo.test.ts`; over MCP one property, `mode=preview|keep|undo` |
| N3. Count what the affected-test selection misses | on every pull request CI compares the tests `test:affected` chose with the failures of the full run and reports any failing test it did not choose; a fixed case that leaves one out on purpose is caught by a test. **Done 2026-12-07 (#67)**: `repomap.ts --missed LOG FILES`, a warning `W K902` in the Linux test job, `tests/repomap.test.ts` |
| N4. Byte-identical builds with a manifest | `build` writes a SHA-256 of every file (and the source and licence of each asset where known) to a manifest; building the same input twice gives the same bytes, and the manifest hash is the same on three OSes in CI. **Done 2026-12-07**: `manifest.json` in every build (origin and licence from the folder's `ASSETS.md`, the engine's and the backend's own), `tests/manifest.test.ts`, the CI job `same-build` (`scripts/evidence.ts --same`, `E K903`) over the three evidence records |
| N5. One answer for a task's context | `repomap --task NAME` gives the definition, the lines that use it, the tests that reach it and the last commit that touched it; its effect on tokens is measured with `scripts/sessioncost.ts` before anything is claimed. **Tool done 2026-12-07**: `node scripts/repomap.ts --task NAME`, `tests/repomap.test.ts`. Measured per answer only (characters x 0.7, the estimate `sessioncost.ts` uses), over eight names: 620 to 2,700 tokens against 2,600 to 4,100 for `--symbol`, `--affected`, `git log` and a 45-line read, and 5,000 to 14,800 with the whole file read. What it does to a whole session is not measured: that needs agent runs, and their budget is the user's |
| N6. Replay reload (borrow 41) | `play` notices a changed file, runs the recorded input again on the new code, carries on at the same tick and names the first tick that differs; a browser test holds both. **Done 2026-12-08**: the server watches the game folder while a `play` page is open and tells it the files changed (`/changes`); the page runs the input so far on the old code and on the new to the tick it is at, goes on from there and shows `reload differs first at tick N` (or `same through tick N`) in its panel and `kiln.reloads()`; a scene or script that does not load leaves the game on the code it had. `tests/browser.test.ts` holds the tick kept, the first differing tick against the headless `kiln diff` comparison, a scene change and a broken script. Only the scene and its scripts are read again: images too, but not sounds, meshes or engine files |
| N7. KilnBench statistics | each scene reports median, P95 and spread over N runs, cold and warm apart, labelled B1 to B6, with a size curve (10,000 / 30,000 / 100,000 entities) and one ablation pair (the solid index off and on); `tests/kilnbench.test.ts` holds the form. **Done 2026-12-08: KilnBench v0.2** (each run in a new process; B3 and B4 listed as not run, with why) |
| N8. Versioned scene grammar and scripts | a scene may begin with `kiln N` and a script with `api N`; an older version is read by a migration step, and a frozen old scene reaches the same hash as its new form. **Machinery done 2026-12-08**: `kiln N` as a scene's first line (K112 for a newer, older or malformed one), `export const api = N` in a script (K134), the steps from an older grammar (`SCENE_STEPS` in `src/scene.ts`, each keeping every line where it was) and API (`API_STEPS` in `src/api.ts`), the same in the browser, and `kiln migrate FILE [--write]`. `tests/version.test.ts` holds the chain with made-up steps, including a frozen scene that reaches the hash of its new form. There is one grammar and one API so far (kiln 1, api 1; the owner chose not to invent an older one), so **the frozen old scene of a real older grammar comes with the first change of grammar**, which adds its step and that scene to the test |

**What only a deterministic, text-first engine can do**

| Step | Done when |
|---|---|
| N9. Generated levels that are proven winnable | an example makes levels from a seed and rules, keeps only those `solve` wins, and the count won and each winning input are the same on three OSes. **Done 2026-12-08**: `kiln gen RULES.ts` (`src/gen.ts`, CLI only) takes a module that exports `level(seed)`, solves each seed's scene and says per seed won (tick, states, the input's SHA-256) or lost (why); `--out DIR` writes each won level with its input. A seed whose search runs out of time instead of out of ways is an error (K135), since its verdict would depend on the machine. The example `examples/gen/rooms.ts` (a room with rocks, a key and a door) wins 7 of seeds 1 to 12; `scripts/hashes.ts --check`, which CI runs on Linux, macOS and Windows, compares that with `examples/gen/rooms.won`; `tests/gen.test.ts` |
| N10. Graphics settings chosen from measured pass times | resolution and shadow size follow the GPU clock by a written rule (checked in a browser test with a fake clock), fixed on the reference-image path, and measured on the reference PC. **Rule and test done 2026-12-08**: the WebGPU renderer draws at one of five steps (`STEPS` in `web/mesh.ts`: share of the device pixels 1 to 0.5, shadow map 2048 to 512); `tune` takes the GPU time of the frame's passes in windows of 30 readings, goes a step down when the window's median is over 8 ms (holding the step it left for 8 windows) and a step up under 4 ms. A page opened `?offscreen` (`look`, `scripts/images.ts`, the checks) stays at the best step; `?quality=N` stays at step N and `?quality=auto` follows the clock even offscreen. `tests/quality.test.ts` holds the rule, `tests/frames.test.ts` the renderer following a fake clock (`stats.fake`) and the checked path not moving. WebGL2 has no clock here and stays at the best. **The pass times per step on the reference PC are the owner's to measure** (`bench/PROTOCOL.md`) |

**Standard GPU, in this order.** Each step is held by a reference image and a frame time on the reference PC by [`bench/PROTOCOL.md`](bench/PROTOCOL.md): a render graph (borrow 40; done 2026-12-08, `web/graph.ts` runs the WebGPU passes), environment lighting and tone mapping (8; done 2026-12-08), a post-effect chain, cascaded sun shadows (done 2026-12-08: `sky cascades=`, reference image `avenue3d`; the pass time on the reference PC is still to be measured), clustered lighting (10; done 2026-12-08: `sky lamps=`, reference image `lanterns3d`; the pass time on the reference PC is still to be measured), GPU culling with `drawIndirect` (38; done 2026-12-08: `sky cull=1`, reference image `orchard3d`; the pass time on the reference PC is still to be measured), offline LOD (17; done 2026-12-08: `sky lod=`, reference image `boulders3d`; levels made by `src/lod.ts` when served or built), compressed textures (17; done 2026-12-08: `sky vram=1`, reference image `depot3d`; BC1/BC3 and ETC2 made by `src/vram.ts` when served or built; reading KTX2/Basis files is borrow 43, apart), column storage for entities (12).

**Research track: not shipped, not on the scoreboard.** WebGPU has no mesh shaders, no hardware ray tracing and no bindless resources, but compute shaders, 32-bit atomics and indirect draws are enough to try the high-end techniques. Each experiment lives in `spikes/`, which the engine never imports, and is done when `spikes/RESULTS.md` holds its pass times and memory on the reference PC beside the same scene with it switched off.

| Step | Done when |
|---|---|
| N11. High-end rendering on WebGPU compute: probe GI (DDGI-like, software rays) first, then meshlets with compute culling and a 32-bit visibility buffer, ReSTIR for hundreds of lights, virtual texture pages, temporal accumulation that redraws past frames from the tick record so `look` stays exact | each has its measured result and ablation in `spikes/RESULTS.md`; one that pays is offered to the owner as a Standard row |
| N12. Coordinates past ±30,000 units | a design of cell number plus fixed point inside the cell, and an experiment on one axis that leaves every hash in `examples/HASHES` unchanged |

Whether the research track grows back into an Ultra edition is the owner's decision (the document's "사용자가 정할 것"). Until then the line below stands.

## Forge (added 2026-12-20)

The owner approved this on 2026-12-20; the plan, with what was checked and why, is [`docs/FORGE-PLAN-2026-12-20.ko.md`](docs/FORGE-PLAN-2026-12-20.ko.md). Kiln already checks scenes (`check`, `test`, `solve`); Forge does the same for 3D assets. An outside modelling tool made for agents, [Bob](https://github.com/Bndrwe/bob) (MIT), is run as a separate process when an asset is made, and Kiln checks what it writes: the glTF format, the mesh, and how the part behaves in a game. Only a GLB that passes goes into a game, so Bob is never part of a build. All steps below are for the week of 2026-12-21 to 2026-12-27, in any order.

| Step | Done when |
|---|---|
| F0. Three parts from Bob in a Kiln game | one command makes three parts with Bob on Linux (scripts run with a time, memory and folder limit), checks them with Khronos glTF-Validator and `kiln check`, drops them into a rigid-body scene that `solve` wins, and prints ok; the GLB files are committed, so the scene's hash is checked on Linux, macOS and Windows like any example |
| F1. The agent loop, measured | an agent makes ten asset specifications with Bob and fixes them from Kiln's checks; a table of passes, attempts, tokens and time, with the command that remakes it. Seven of ten passing within three attempts is the bar for going on. API spend at most $10 |
| Asset checks as errors | a mesh check (closed, manifold, boundary edges, shells, volume, area, bounds, degenerate faces) and glTF-Validator report through `check` with an error code each; five broken meshes and a broken GLB are each caught by their own code |
| An agent's way in | a `SKILL.md` that a new agent session reads before anything else; two of three fresh sessions make an example game pass `check` and `test` from it alone |
| Desktop and web packaging | `kiln desktop` is extended, or a sibling command added, so that one command turns a built game into files people can run or host anywhere: a bundle that carries its own browser engine (Electron and Tauri measured side by side: size, start time, WebGPU and threads on each OS) for Windows, macOS and Linux, and the web build as an HTML5 zip of the kind itch.io takes. Done when CI builds the bundles on all three OSes and each one starts an example with no Chrome or Edge installed and reaches the same state hash as the browser. Kiln is an engine, so uploading to a store is not part of the plan (owner, 2026-12-20): a game's maker uploads their own game |
| A contributor's way in | the issue form gains baseline, reproduction, done-when and test-command fields; six new issue drafts; the progress page counts people who ran Kiln, opened an issue, opened a pull request, had one merged and came back |

Not taken: a native runtime with its own GPU backend (Vulkan, Metal, Direct3D 12 or wgpu). [`docs/NEXTGEN-2026-12-07.ko.md`](docs/NEXTGEN-2026-12-07.ko.md) found it at odds with "no build step, no dependencies", and the browser's WebGPU already runs on those APIs. It stays an open question, to be reopened if a game needs what a browser cannot give.

## Not planned

- Ultra and what only Unreal has: GPU-driven LOD, dynamic global illumination, world streaming ("Left with Ultra" in the scoreboard). The research track above measures some of these techniques without shipping them.
- Consoles and an asset store in the open engine: they need contracts and other people's work, not code. Console ports are a candidate paid service under "Sustainability" above.

## Sustainability (added 2026-12-09)

Kiln stays dual-licensed under MIT or Apache-2.0. GPL was considered and rejected: `build` puts the engine inside the game's files, so a GPL engine would make every game GPL. There is no contributor license agreement; the core is MIT/Apache, so a contribution can already be used in commercial products as it is.

The promise: the engine, both editions, the AI tools (`check`, `solve`, `look`, `guide`, the MCP server) and determinism stay under MIT/Apache. Nothing in them moves behind a payment.

The plan is sponsorship and support contracts with an open core, after the Godot model: a non-profit foundation or fund takes donations for development, and a separate company sells commercial services (as the Godot Foundation and W4 Games do). Candidates for paid services, none of them built yet: hosted builds and agent runs, judging and dashboards for teams, console ports, and support contracts.

Support goes by bank transfer only (owner, 2026-12-17, confirmed 2026-12-20); there is no GitHub Sponsors or Open Collective account, so there is no `.github/FUNDING.yml` and no sponsor button. The owner fills in the account details on the [Kiln website](https://seojunlee-code.github.io/kiln/about/) himself; the README and [`docs/SPONSORS.md`](docs/SPONSORS.md) say how a sponsor is listed.

## Engineering Challenges

Problems for someone who knows the field: physics, rendering, search. Each one is open, has a known current state, and has a condition that says it is solved. They are larger than a good first issue; say on the issue that you are taking one before you start, and expect to write the tests the condition names.

| Challenge | Field | Today | Solved when |
|---|---|---|---|
| A round or polygon mover that is not turned, against a solid a `quat` turns | physics (`src/round.ts`) | met as the box that holds the solid. A mover turned any way meets circles, polygons and turned solids as it stands since 2026-12-04 (PR #51: `stop3` in `src/round.ts`, seven stops worked by hand in `tests/turnedmeets.test.ts`, example `diamond3d` in `examples/HASHES`) | stops worked out by hand in a test like `tests/turnedmeets.test.ts`, in 3D, and an example in `examples/HASHES` on three OSes |
| Rigid bodies without allocation per tick | physics, performance (`src/physics.ts`, `backends/rapier`) | bodies at rest and a mover against them allocate nothing (#55: `tumble3d` held in `tests/alloc.test.ts`, every hash unchanged). A body that moves is read back each tick, and Rapier hands each of its 13 values from WebAssembly to JavaScript as a new number: about 200 bytes a tick for each body awake (`quarry3d`, held under 1,000) | a moving body read without a new object per value (Rapier writing into memory Kiln can see, or a binding that returns them together), `quarry3d` held to zero, its hash unchanged |
| Rigid bodies in 2D | physics | **gated** 2026-12-17: a scene drawn in 2D keeps the backend's bodies on the x/y plane (the part `flat`) | done: a 2D scene with rigid bodies pinned in `tests/rigid2d.test.ts` on three OSes (a test, not an example, so that the part is not counted in the Standard budget of everything) and replayed in a browser; the scoreboard row gated |
| Environment lighting and tone mapping for PBR | rendering (`web/gpu.ts`) | one sun, a fixed sky and ground ambient; done 2026-12-08: `sky env=FILE` lights PBR materials from a map made by `scripts/envmap.ts` (a studio, or a `.hdr`), tone mapping is Khronos PBR Neutral, the map is drawn as the backdrop, and `gallery3d` has the reference image | a reference image of `gallery3d` lit by an environment map, and the row's bracket shorter by that |
| Post effects | rendering | gated in part (2026-12-08: `sky bloom=`, reference image `glow3d`; the chain is a part, but its hook took the 3D budget from 129,800 to 130,800. Then `sky ao=`, screen-space ambient occlusion in the same part, reference image `nook3d`, inside the 3D budget of 130,900 without raising it. Then `sky taa=`, temporal upscaling in the same part, reference image `fence3d`; its hook took the 3D budget to 131,100) | a WebGPU pass chain (tone mapping, bloom) with a reference image, inside the 3D byte budget for games that do not use it |
| Shadows from point lights, cascaded sun shadows | rendering | the sun's only. Cascades done 2026-12-08: `sky cascades=2..4` cuts the view by distance into that many maps (WebGPU, the part `cascade`), reference image `avenue3d`; the hook took the 3D budget to 132,600. Point lights throw none | a reference image each, and frame time with many lights measured on the reference PC |
| Animation blending and IK | rendering, animation (`web/gltf.ts`) | done 2026-12-16: crossfades (`clip fade=`, #181), two clips blended by a weight (`clip mix= w=`) and a chain of nodes reaching for an entity (`ik`, cyclic coordinate descent), posed on the CPU; tests against the two clips at weights 0, 1/2 and 1 and against where a chain must lie for a point far to either side or straight above (`tests/pose.test.ts`), reference image `reach3d`. Left: joint limits and pole targets | two clips blended by a weight and a two-bone IK, each checked against poses worked by hand |
| `solve` past fixed holds | search (`src/solve.ts`) | each choice is held for `--step` ticks; what a script opens for a reason other than where the steered entity stands is found only by trying | a level where the hold length matters and one where a key held opens a door, both won, with the states searched pinned in a test |
| `solve` and gravity in 2D | search | in 2D the distance estimate ignores gravity, so a way through the air counts | a 2D level with a pit the estimate gets wrong today, won in fewer states, pinned in `tests/solveway.test.ts` |
| Parallel simulation that reaches the serial hash | core (`src/sim.ts`) | none; the decision so far is against it inside a tick (determinism, and GitHub Pages cannot send the headers shared memory needs) | either a parallel tick that reaches the same hash on three OSes, or measurements that show it is not worth it, written into the scoreboard row |
| Triggers that cannot be jumped | core | a trigger looks at overlap once a tick, so something very fast can pass through one | a swept trigger test that fails today, and the crowd benchmarks no slower |

## How this file changes

In the same pull request that finishes a step: the step's state names the pull request, and the scoreboard's counts move with it if a row did. A new step needs a condition that can be checked; "make it better" is not one.
