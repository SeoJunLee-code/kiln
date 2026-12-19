# Changelog

Kiln has no stable API yet. Versions below 1.0 can change scene syntax, file formats and hashes between releases; each entry says what did.

## Unreleased

- **Box2D is the 2D default, and ships in builds** (2026-12-19): a 2D scene with `rigid` bodies and no `physics=` now runs on Box2D (before, its bodies did nothing: K316). **Behaviour change**: such a scene now simulates; saved state text writes `physics=box2d`. `physics=rapier` still runs Rapier in 2D, and 3D scenes still name it. `kiln build` and `kiln desktop` carry the backend: a cross-origin isolated page (`kiln desktop` now sends COOP/COEP) runs the threaded build on up to 4 cores, any other page the single-thread compat build, with the same state hash. A built 2D physics game's backend is 0.62 MB instead of Rapier's 4.39 MB (gzip 0.23 vs 1.66 MB); the six Box2D benchmark scenes tick 9.5–17× faster than main's Rapier on one thread, 5.9–10× in the compat build. No example hash changed. Ledger `docs/BOX2D-DEFAULT-2026-12-19.ko.md`.
- **Box2D built by Kiln, with threads that help** (#276): `backends/box2d/kbox2d.wasm` is Box2D v3 compiled by clang to WebAssembly (`backends/box2d/kb/build.sh`, no Emscripten; CI rebuilds it and compares the bytes), with a task system on wasm threads. Same physics bit for bit as before; `KILN_PHYS_THREADS=4` now speeds large worlds 1.4× to 2.0× (Kiln's whole tick 9× to 40× faster than with Rapier on the six benchmark scenes, [docs/PHYS2D30-2026-12-19.ko.md](docs/PHYS2D30-2026-12-19.ko.md)). The 30× goal for all six was not reached: on the measuring machine native Box2D itself is above that line for three scenes (`IMPOSSIBLE.md`). `physics=box2d` needs nothing installed.
- **2D physics pipeline** (#273): `physics=box2d` runs a 2D scene on Box2D v3 (WASM). Bodies' state comes back in one block and is written into the components column by column; bodies are looked over again only after a change of who has which component; many worlds stepped in turn each keep their own query answers and solid index; a world from 1,000 bodies is solved on `KILN_PHYS_THREADS` threads. Same hash on 1 and 4 threads and on the build without SIMD. Kiln's whole tick is 10.9× to 22.3× faster than with Rapier on the six Box2D benchmark scenes ([docs/PHYSPIPE-2026-12-18.ko.md](docs/PHYSPIPE-2026-12-18.ko.md)). `build` does not ship it yet. Example hashes unchanged.
- **3D physics backend experiment** (#277): Rapier 3D (deterministic) was measured against Box3D and Jolt (cross-platform deterministic), both built to WASM by `bench/physbench/build3d.sh` with SIMD and pthreads. CI rebuilds them to the same bytes. The four scenes were 1,000 and 2,000 crates, Box3D's large pyramid and many pyramids. Every engine gives the same hashes on Linux, macOS and Windows and at 1 and 4 threads. At 1 thread Box3D is 2.5× to 3.3× faster and Jolt 0.5× to 1.9×, below the 10× bar, so 3D stays on Rapier ([docs/PHYS3D-2026-12-19.ko.md](docs/PHYS3D-2026-12-19.ko.md)). Engine unchanged.

## v0.1.0 — 2026-12-18

The first tagged version. Everything before it is in the pull requests on GitHub (squash-merged, one commit each on `main`).

What it is: a game engine whose main user is an AI agent. Scenes are text, the core is deterministic (fixed tick, fixed-point math, the same state hash on Linux, macOS and Windows in CI), `kiln test` checks a scene's own `expect` lines without a window, `kiln solve` searches for an input that finishes a level, and the whole engine is one MCP tool.

In this version:

- **Editions**: `build --edition lite|standard`; every example and demo is held to its hash under its edition. A part (UI fields, tweens, one-way platforms, pause, ...) adds its bytes only to a game that uses it.
- **2D**: rigid bodies over Rapier (3D solver held to a plane), circles, capsules and polygons, one-way platforms, pause, camera limits, parallax, sprite alpha, named animation clips, particles, sound with pitch and place.
- **UI**: grids, buttons with focus, sliders, text fields of one line or several (caret, selection, clipboard, wrapping, wheel and drag scrolling, drag selection), tabs, lists, trees, pop-ups, nine-slice panels, rich text, tween chains; all input recorded and replayed to the same hash.
- **Search**: `solve --threads N` runs one search over worker threads with the same output for any N.
- **Demos**: rebuilds of three Godot 2D demos (Platformer, Dodge the Creeps, a role-playing game) with new assets, each won by `solve` and pinned by hash (`proof/demos`).
- **Measured against other engines**: physics throughput against Box2D v3 and Rapier 2D (`docs/PHYSBENCH-2026-12-17.ko.md`). Kiln is far slower per step; see the README's numbers.

Known limits: the 2D physics never sleeps a body and is about 30 times slower per step than Box2D on the same scene; `solve` does not reach its speed goals (dodge full 5 s); nobody outside the project has played the demos. The full list is in `docs/STATE.md` and `docs/PARITY.md`.
