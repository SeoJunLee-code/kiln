# Roadmap

Updated 2026-12-04. [`docs/PARITY.md`](docs/PARITY.md) says where every feature stands; this file says what is taken next and when each step counts as done. A step is done when its condition holds in CI or in a file in this repository, not when someone says it is. The step's line then names the pull request that did it.

The next goal is not ten more features. It is a project that someone from outside can join without getting lost: they can see what works, what is missing, what to pick up, and how to show that their change works. The rule of the scoreboard stays: **a feature that can regress without a check failing does not count**, and keeping what works comes before adding what is new.

Kiln has two editions over one core, **Lite** and **Standard** ([`docs/EDITIONS.md`](docs/EDITIONS.md)). Ultra, an Unreal-class edition, was removed on 2026-12-02; what only Unreal has is listed under "Left with Ultra" in the scoreboard and is not planned.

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
| The Standard rows at none: post effects, rigid bodies in 2D, parallel simulation | each row gated, or taken off the scoreboard by the owner with the reason written down |
| KilnBench v0.2 | browser scenes (frame time, first frame), with the rules for browser, GPU and flags; the same scenes ported to Godot by [`bench/PROTOCOL.md`](bench/PROTOCOL.md) |

## Not planned

- Ultra and what only Unreal has: GPU-driven LOD, dynamic global illumination, world streaming ("Left with Ultra" in the scoreboard).
- Consoles and an asset store: they need contracts and other people's work, not code.

## Engineering Challenges

Problems for someone who knows the field: physics, rendering, search. Each one is open, has a known current state, and has a condition that says it is solved. They are larger than a good first issue; say on the issue that you are taking one before you start, and expect to write the tests the condition names.

| Challenge | Field | Today | Solved when |
|---|---|---|---|
| A round or polygon mover that is not turned, against a solid a `quat` turns | physics (`src/round.ts`) | met as the box that holds the solid. A mover turned any way meets circles, polygons and turned solids as it stands since 2026-12-04 (PR #51: `stop3` in `src/round.ts`, seven stops worked by hand in `tests/turnedmeets.test.ts`, example `diamond3d` in `examples/HASHES`) | stops worked out by hand in a test like `tests/turnedmeets.test.ts`, in 3D, and an example in `examples/HASHES` on three OSes |
| Rigid bodies without allocation per tick | physics, performance (`src/physics.ts`, `backends/rapier`) | bodies at rest and a mover against them allocate nothing (#55: `tumble3d` held in `tests/alloc.test.ts`, every hash unchanged). A body that moves is read back each tick, and Rapier hands each of its 13 values from WebAssembly to JavaScript as a new number: about 200 bytes a tick for each body awake (`quarry3d`, held under 1,000) | a moving body read without a new object per value (Rapier writing into memory Kiln can see, or a binding that returns them together), `quarry3d` held to zero, its hash unchanged |
| Rigid bodies in 2D | physics | none: the backend is 3D and nothing keeps a 2D scene's bodies out of z | a 2D example with rigid bodies in `examples/HASHES` on three OSes, and the scoreboard row gated |
| Environment lighting and tone mapping for PBR | rendering (`web/gpu.ts`) | one sun, a fixed sky and ground ambient; tone mapping is a clamp at 1, so metal reflects a made-up sky | a reference image of `gallery3d` lit by an environment map, and the row's bracket shorter by that |
| Post effects | rendering | none | a WebGPU pass chain (tone mapping, bloom) with a reference image, inside the 3D byte budget for games that do not use it |
| Shadows from point lights, cascaded sun shadows | rendering | one shadow map, the sun's | a reference image each, and frame time with many lights measured on the reference PC |
| Animation blending and IK | rendering, animation (`web/gltf.ts`) | clips play one at a time, posed on the CPU | two clips blended by a weight and a two-bone IK, each checked against poses worked by hand |
| `solve` past fixed holds | search (`src/solve.ts`) | each choice is held for `--step` ticks; what a script opens for a reason other than where the steered entity stands is found only by trying | a level where the hold length matters and one where a key held opens a door, both won, with the states searched pinned in a test |
| `solve` and gravity in 2D | search | in 2D the distance estimate ignores gravity, so a way through the air counts | a 2D level with a pit the estimate gets wrong today, won in fewer states, pinned in `tests/solveway.test.ts` |
| Parallel simulation that reaches the serial hash | core (`src/sim.ts`) | none; the decision so far is against it inside a tick (determinism, and GitHub Pages cannot send the headers shared memory needs) | either a parallel tick that reaches the same hash on three OSes, or measurements that show it is not worth it, written into the scoreboard row |
| Triggers that cannot be jumped | core | a trigger looks at overlap once a tick, so something very fast can pass through one | a swept trigger test that fails today, and the crowd benchmarks no slower |

## How this file changes

In the same pull request that finishes a step: the step's state names the pull request, and the scoreboard's counts move with it if a row did. A new step needs a condition that can be checked; "make it better" is not one.
