# Third-party material

The engine's core (`src/`, `web/`) has no dependency and contains no third-party code; two font files stand in `web/fonts/`. The optional physics backends under `backends/` carry the physics engines below.

| What | Where it is used | Licence |
|---|---|---|
| [Rapier](https://rapier.rs) 0.21.0, deterministic WASM build (`@dimforge/rapier3d-deterministic-compat`) | the optional physics backend, `backends/rapier/`, installed from the registry at a pinned version; not vendored; a built game ships it with its WebAssembly in a file of its own, and the module says it was changed so | Apache-2.0 |
| [Box2D](https://github.com/erincatto/box2d) v3 (the [box2d3-wasm](https://github.com/Birch-san/box2d) fork at `e79427d`, plus `backends/box2d/kb/box2d.patch`) | the 2D physics backend, compiled into `backends/box2d/kbox2d.wasm` and `kbox2d-compat.wasm` by `backends/box2d/kb/build.sh`; notice in `backends/box2d/LICENSE`, shipped beside the wasm in a build | MIT (© 2022 Erin Catto) |
| [Box3D](https://github.com/erincatto/box3d) at `804557e`, plus `backends/box3d/k3/box3d.patch` | the 3D physics backend `physics=box3d`, compiled into `backends/box3d/kbox3d.wasm` and `kbox3d-compat.wasm` by `backends/box3d/k3/build.sh`; notice in `backends/box3d/LICENSE` | MIT (© 2026 Erin Catto) |
| [Verstable](https://github.com/JacksonAllan/Verstable) (© 2023-2025 Jackson L. Allan) and a quicksort (© 2013, 2017 Alexey Tourbin), in Box2D's and Box3D's own `src/`; [rapidhash](https://github.com/Nicoshev/rapidhash) (© 2025 Nicolas De Carli), in Box3D's | compiled into the same wasm files; notices in `backends/box2d/LICENSE` and `backends/box3d/LICENSE` | MIT |
| [Emscripten](https://emscripten.org) 4.0.10 | compiles Box3D; its runtime (the JavaScript loader `backends/box3d/kbox3d.mjs`, `kbox3d-compat.mjs`, and the C library [musl](https://musl.libc.org) linked into the wasm) is in those files; both notices in `backends/box3d/LICENSE` | MIT (Emscripten also offers University of Illinois/NCSA) |
| [Barlow](https://github.com/jpt/barlow) Condensed Bold and Semi Condensed SemiBold, latin part, from `@fontsource/barlow-condensed` and `@fontsource/barlow-semi-condensed` 5.3.1, unchanged | the letters of a game of one file (`src/page`), `web/fonts/`; a build of such a game carries both files with their licence | SIL OFL 1.1 (© 2017 The Barlow Project Authors), `web/fonts/OFL.txt` |
| [Node.js](https://nodejs.org) 24.24.0, official build (SHA-256 pinned in `src/bundle.ts`) | the program `node/node` of a per-OS bundle (`scripts/bundle.ts`), taken unchanged from the official archive with its `LICENSE` beside it in `node/`; not in the repository | MIT, with the bundled libraries' licences in that `LICENSE` |
| [Electron](https://www.electronjs.org) 45.6.1 (Chromium 156), official build (SHA-256 pinned in `src/package.ts`) | a packaged game's window (`kiln desktop --engine electron`) and a bundle's `engine/` folder, its zip copied unchanged with its `LICENSE` and `LICENSES.chromium.html`; not in the repository | MIT, Chromium's parts under the licences listed in `LICENSES.chromium.html` |
| [Godot Engine](https://github.com/godotengine/godot) 4.7.2 | read for design, defaults and API shapes ([`docs/GODOT-NOTES.md`](docs/GODOT-NOTES.md)). **No code was copied or translated.** If that changes, the file that carries it names its origin and the notice below applies to it | MIT |
| [The 20 Games Challenge](https://20gameschallenge.com) | the public task list the held-out specs under `proof/compare/` follow; their text is rewritten, with what was added marked | MIT (© 2022 Matthew S) |
| Godot 4.7.2 as a tool | exported two glTF test models (`examples/godot/`, see `examples/ASSETS.md`); the other side of the comparison in `proof/compare/` | MIT |
| [Bob](https://github.com/Bndrwe/bob) 0.1.10 as a tool | made the three Kiln Forge parts `forge/*.glb` from `forge/*.pipe`; the pinned release binary runs only in `scripts/forge.ts` and CI's Linux job, never in a built game (`forge/README.md`) | MIT (© 2026 Andrew) |
| [glTF-Validator](https://github.com/KhronosGroup/glTF-Validator) 2.0.0-dev.3.10 (npm `gltf-validator`) | checks a 3D part (`kiln check part.glb`) and the Kiln Forge parts, an optional package in `tools/gltf-validator/`, installed from the registry at a pinned version; not vendored, never in a built game | Apache-2.0 |
| [glTF-Sample-Assets](https://github.com/KhronosGroup/glTF-Sample-Assets) (Khronos Group) | eighteen models the glTF reader is tested on, unchanged, in `tests/gltf-samples/` (list there); never in a built game | CC0-1.0 |

Nothing from Godot's own `thirdparty/` folder was read for reuse; those libraries carry
their own licences.

## Godot Engine notice (for anything taken from it)

Copyright (c) 2014-present Godot Engine contributors.
Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.

Permission is hereby granted, free of charge, to any person obtaining a copy of this
software and associated documentation files (the "Software"), to deal in the Software
without restriction, including without limitation the rights to use, copy, modify, merge,
publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons
to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or
substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR
PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE
FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
DEALINGS IN THE SOFTWARE.

## Box2D and Box3D notice

Box2D: Copyright (c) 2022 Erin Catto. Box3D: Copyright (c) 2026 Erin Catto. Both under the MIT License, whose text is
the one in the Godot notice above with these copyright lines; the full files, with the notices of the code inside
them, are `backends/box2d/LICENSE` and `backends/box3d/LICENSE`.
