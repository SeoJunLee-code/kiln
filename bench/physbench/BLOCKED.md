# What could not be built or run (verbatim), and what was done instead

Machine of record: Intel Xeon @ 2.30 GHz (AVX2), 4 cores, 15.7 GB, Linux container, Node 24.22.3,
gcc 13.3.0, cmake 3.28.3. No numbers below are estimated; a missing cell in the report means the
run did not happen.

## 1. Box2D WASM (box2d3-wasm 7.0.1) with more than 128 worlds

```
node bench/physbench/box2d-wasm.ts --scene small --envs 129 --steps 3
wasm://wasm/002a0ee2:1
RuntimeError: memory access out of bounds
    at wasm://wasm/002a0ee2:wasm-function[118]:0xb2fc
    at wasm://wasm/002a0ee2:wasm-function[436]:0x313ab
    at wasm://wasm/002a0ee2:wasm-function[122]:0xb461
    at Object.b2CreateBody (.../box2d3-wasm/build/dist/es/deluxe/Box2D.deluxe.mjs:2805:16)
```
(`--envs 128` runs; 129 traps.) The npm build uses Box2D's default `B2_MAX_WORLDS = 128`
(`include/box2d/constants.h:45-48`). Rebuilding box2d3-wasm with a larger value needs Emscripten,
which is not installed here, so the WASM row has no 1000-env value. `box2d-wasm.ts` now refuses
`--envs > 128` with exit code 4 and run.ts does not schedule it.

Native Box2D has the same limit by default; `setup.sh` builds it with `-DB2_MAX_WORLDS=1024`
(the macro is `#ifndef`-guarded, so this is configuration, not a source change; it only sizes the
static world table).

## 2. Non-compat Rapier packages in plain Node

```
npm i @dimforge/rapier2d@0.21.0
node -e "import('@dimforge/rapier2d')"
Error: Cannot find package '.../node_modules/@dimforge/rapier2d/index.js' imported from ...
node -e "import('@dimforge/rapier2d/rapier.js')"
Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../node_modules/@dimforge/rapier2d/exports' imported from .../node_modules/@dimforge/rapier2d/rapier.js
```
The non-compat package has only a `module` field and extension-less ESM imports (bundler layout).
Used `@dimforge/rapier2d-compat@0.21.0` and `@dimforge/rapier2d-deterministic-compat@0.21.0`
instead: same Rust/wasm code, wasm embedded as base64 and instantiated by `init()`.

## 3. Not ported (choice, not a failure)

- rain: ragdolls (`shared/human.c`, 11 bodies + 10 jointed limbs with friction/springs) spawned and
  destroyed every 8 steps. Native Box2D only.
- compounds, junkyard, washer, sleep: available in the native driver (Box2D's own `Create*`), not in
  run.ts's matrix and not ported.
- spinner in box2d-wasm: the chain API needs a points array marshalled through embind; not written.

## 4. Box2D's own benchmark app

Built (`.deps/box2d-build/bin/benchmark`) and run single thread (`-t=1 -w=1 -r=1`) for the
unmodified scenes as a timing cross-check (`box2d-ref` rows). It runs only at Box2D's own step
counts, so it is skipped in `--quick`. It prints no state hash.
