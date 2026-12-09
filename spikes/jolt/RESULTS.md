# Jolt Physics determinism spike (2026-12-09)

Question: can Jolt Physics, as shipped on npm (`jolt-physics`), give Kiln the same state hash
for the same input, across runs, processes, builds and job-system thread counts, and plausibly
across Linux, macOS and Windows? This was asked before any comparison with Rapier.

Files: `package.json` and `package-lock.json` pin `jolt-physics` 1.1.2. `jolt.ts` is the scene and
hash, with `--check`/`--write` against `EXPECTED`. `buildflags.ts` is a runtime probe for the
determinism define.

## Versions

| | |
|---|---|
| npm package | `jolt-physics` 1.1.2 (JoltPhysics.js tag `1.1.2`, commit `4a180925`) |
| Jolt core | 5.7.0, commit `1a14e5e6` (2026-11-21), pinned by JoltPhysics.js `CMakeLists.txt` FetchContent |
| Builds tested | `wasm`, `wasm-compat`, `asm`, `wasm-multithread`, `wasm-compat-multithread` (Distribution, `-O3`) |
| Runtime | Node v24.22.3, Linux x86-64, 4 vCPU cloud container (noisy, shared) |

## Is the npm build cross-platform deterministic (`CROSS_PLATFORM_DETERMINISTIC`)?

**No. The flag is OFF in the published npm builds.** The evidence:

1. JoltPhysics.js `CMakeLists.txt` at tag 1.1.2: `option(CROSS_PLATFORM_DETERMINISTIC "Cross platform deterministic" OFF)`.
   Only when it is ON does it add `-DJPH_CROSS_PLATFORM_DETERMINISTIC` to the glue. Jolt's own
   `Build/CMakeLists.txt` has the same option, also defaulting to OFF.
2. The npm package is published from CI (`.github/workflows/build-and-deploy.yml` →
   `ci/build-examples.sh` → `npm run build` → `sh build.sh`). `build.sh` runs plain
   `cmake -B Build/Distribution/ST -DCMAKE_BUILD_TYPE=Distribution` and
   `... /MT -DENABLE_MULTI_THREADING=ON -DENABLE_SIMD=ON`, with no extra flags.
3. A runtime probe (`node buildflags.ts`) shows it in the binary. With the define, Jolt negates as
   `0.0f - x`; without it, as `-x`. `Vec3(0,0,1).GetNormalizedPerpendicular().z` is therefore `-0`
   without the define and `+0` with it. The single-thread builds (`wasm`, `wasm-compat`, `asm`)
   return **`-0`, so the define is OFF**. The multithread builds use Jolt's SSE path (it is built
   with `-msimd128`), which always computes `0 - v`, so the probe cannot tell there. Those builds
   come from the same `build.sh` with the same (absent) flag.
4. The README describes the option as opt-in: "`-DCROSS_PLATFORM_DETERMINISTIC=ON` builds the
   library so that it produces the same results as the native version". A secondary source (the
   PlayCanvas "ammo alternatives" page, seen only as a search snippet) also says that the prebuilt
   packages do not set it.

**Why this may not matter for WASM.** Jolt's own guarantee (Docs/Architecture.md, "Deterministic
Simulation") is that the simulation is deterministic given the same API call order and **the same
binary code**. The flag exists to make *different* binaries agree: different compilers, ISAs, or
FMA/`rsqrt` approximations. A `.wasm` file is one binary on every OS and CPU. Wasm float arithmetic
is IEEE-754 with round-to-nearest, with no implicit FMA and no x87. Its only non-determinism is the
bit pattern of NaNs, plus the relaxed-SIMD ops. The checks on this build:

- Jolt adds `-ffp-contract=off` for every Emscripten build (`if (CROSS_PLATFORM_DETERMINISTIC OR NOT USE_FMADD OR EMSCRIPTEN)`).
- The MT `.wasm` uses only standard SIMD128 (`f32x4.*`). `wasm-opcodecnt` finds no relaxed-SIMD
  opcodes (`relaxed_madd`, `laneselect`, ...). The ST `.wasm` has no SIMD at all.
- The JS glue imports no `Math.sin/cos/pow/exp` (the only `Math.*` calls are in time-zone and heap
  helpers). All libm is inside the wasm, and Jolt uses its own `Sin`/`Cos` anyway.

So the same npm `.wasm` is expected to give the same bits on Linux, macOS (arm64) and Windows.
**This is inferred, not measured.** Only the three-OS CI job below can confirm it. A NaN appearing
in the simulation would be the one hole: its bit pattern can differ between x86 and ARM.

## Hashes

Scene (`jolt.ts`): a static floor with four walls, N dynamic bodies (one third spheres, the rest
boxes of random size), with random orientation and spin, dropped on a 1 m grid in layers of
side x side (side = max(10, ceil(sqrt(N/8)))). Every 25th body has a `DistanceConstraint` to its
neighbour. The scene runs 600 steps at 1/60 s with 1 collision step. The hash is FNV-1a over the
float32 bit patterns of position, rotation, linear and angular velocity, plus the awake flag of
every body in creation order. `mid` is taken after step 300 and `end` after step 600.
`threads` = main thread + (threads-1) job-system workers, via `JoltSettings.mMaxWorkerThreads`.
`navigator.hardwareConcurrency` is raised so that `JoltInterface`'s `hardware_concurrency()-1` cap
does not apply, so threads=8 really runs 7 workers on this 4-vCPU box.

| N | contacts cap | build | threads | runs | mid / end |
|---|---|---|---|---|---|
| 1000 | 10240 | wasm | 1 | 2 in-process + 2 processes | `40d3b87c` / `b9faabbc` |
| 1000 | 10240 | wasm-compat | 1 | 2 in-process | `40d3b87c` / `b9faabbc` |
| 1000 | 10240 | asm (asm.js) | 1 | 1 process | `40d3b87c` / `b9faabbc` |
| 1000 | 10240 | wasm-multithread | 1, 2, 4, 8 | 2 in-process each + 1 process each | `40d3b87c` / `b9faabbc` |
| 1000 | 10240 | wasm-compat-multithread | 4, 8 | 2 in-process + 1 process | `40d3b87c` / `b9faabbc` |
| 500 | 10240 | wasm 1; wasm-multithread 1, 2, 4, 8 | | 1 process each | `5f7f3134` / `642b19cf` |
| 2000 | 10240 | wasm 1; wasm-multithread 1, 2, 4, 8 (8: 3 in-process) | | | `5c3e71ce` / `a84cebae` |
| 5000 | 16384 | wasm 1; wasm-multithread 1, 2, 4 (x2), 8; compat-mt 3 (x2) | | | `a33c6fdc` / `c50225ab` |
| 5000 | **10240** | wasm 1; wasm-multithread 1 | | | `9572b566` / `730bd691` |
| 5000 | **10240** | wasm-multithread 2 | | | `3c7ec449` / `3a4b1f1c` |
| 5000 | **10240** | wasm-multithread 4 (3 runs) | | | `722b41d7`/`7502a7b7`, `df4f9563`/`2ef56907`, `c2c4d313`/`c95bd366` |
| 5000 | **10240** | wasm-multithread 8 | | | `aaccc7b5` / `662711f3` |

Findings:

- **When no buffer overflows, everything agrees bit for bit.** That covers runs in one process,
  separate processes, thread counts 1, 2, 3, 4 and 8, `wasm` vs `wasm-compat`, and even the scalar
  ST build vs the SIMD MT build vs asm.js. That the scalar build matches the SIMD build is an
  empirical observation for this scene, not a guarantee: the two take different code paths (the
  `-0` probe above differs between them). Pin one build anyway.
- **When the contact-constraint buffer overflows, the MT build with more than one thread is not
  deterministic, even from run to run.** At N=5000 the pile needs more than the default
  `mMaxContactConstraints` = 10240. Jolt reserves constraint slots with an atomic `fetch_add` and
  drops whatever does not fit (`EPhysicsUpdateError::ContactConstraintsFull`). Which contacts get
  dropped depends on thread timing. The physics is also wrong (bodies sink: maxY 1.96–2.19 vs 3.61).
  With one thread the drop is deterministic but still wrong.
- **The JS API hides this error.** `JoltInterface.Step()` returns `void` and discards
  `PhysicsSystem::Update`'s error mask. So Kiln could not even detect an overflow without patching
  JoltJS.
- **The JS API puts a hard ceiling on the cap.** The temp allocator is fixed at 10 MB
  (`JoltSettings::mTempAllocatorSize` exists in `JoltJS.h` but is not in the IDL, so JS cannot set
  it). `mMaxContactConstraints` = 20480 aborts on the first step with
  `TempAllocator: Out of memory`. 16384 works, so about 5000 bodies in one pile is near the limit
  of the stock npm build.

## Timings (median ms per step, 600 steps; noisy shared 4-vCPU container)

| N | wasm (ST) | wasm-mt 1 | wasm-mt 2 | wasm-mt 4 | wasm-mt 8 |
|---|---|---|---|---|---|
| 500 | 3.5 | 1.9 | 3.0 | 3.0 | 3.0 |
| 1000 | 7.0–7.7 | 4.0–4.5 | 6.1 | 5.6–6.0 | 5.5–6.1 |
| 2000 | 24.1 | 12.2 | 13.6 | 16.3 | 17.7 |
| 5000 (cap 16384) | 83.2 | 52.9 | 36.6 (3 threads: 30.5) | 44.8–46.9 | 47.2 |

`asm` at N=1000: 19.7 ms. The MT build at one thread is about 1.6–2x faster than the ST build
because it has SIMD. Extra threads help only at 5000 bodies, and only up to 2–3 threads. On this
4-vCPU box more threads are slower. These numbers say nothing about a dedicated machine. The MT
builds also pre-spawn 16 pthread workers on load (`PTHREAD_POOL_SIZE=16`). In a browser they need
SharedArrayBuffer, so the page must be cross-origin isolated. The CMake comment also warns that MT
does not work in Safari or with JS callbacks.

## How Jolt partitions islands and parallelizes solving

Sources: Jolt Docs/Architecture.md ("Sleeping", "The Simulation Step", "Deterministic
Simulation"), and `Jolt/Physics/PhysicsSystem.cpp`, `IslandBuilder.cpp`,
`LargeIslandSplitter.{h,cpp}`, `Constraints/ContactConstraintManager.cpp` and
`Constraints/ConstraintManager.cpp` at commit `1a14e5e6`.

`PhysicsSystem::Update` is a graph of jobs on the `JobSystem`: apply gravity, determine active
constraints, broad phase pair finding, narrow phase, build islands, finalize islands, solve
velocity, integrate, solve position, and sleep. Collision jobs pull body pairs from shared queues
with atomics. Contact constraints are written into one buffer at an atomically reserved slot, so
**their order in memory depends on thread timing**. The `IslandBuilder` links bodies that touch or
share a constraint (union-find style, with links written from many threads). It then builds
islands by looping over body indices from low to high, so island membership does not depend on
which thread found a contact. Islands are sorted largest-first with Jolt's own `QuickSort`, for
load balancing. Then, per island, **constraints are sorted by (priority, constraint index) and
contacts by a sort key derived from the body pair, then body IDs**. The comment says "Sort contacts
to give a deterministic simulation". That sort removes the thread-timing order before any solving
happens.

Islands are independent, so each one is solved by whichever thread takes it. Islands with more than
128 constraints and contacts go to the `LargeIslandSplitter`, which implements Chen et al.,
"High-Performance Physical Simulations on Next-Generation Architecture with Many Cores". It walks
the already-sorted contacts and constraints in order and puts each into the first of up to 31
"splits" where neither body is used yet, tracking this with a per-body 32-bit split mask. Leftovers
and tiny splits go into one non-parallel split. Within a split no two constraints share a body, so
the threads can solve it in any order and get the same result. Splits and iterations are separated
by barriers, and the iteration counts come from `PhysicsSettings`. The split assignment is
sequential, depends only on the sorted order, and does not depend on the thread count or on
whether more threads exist. `mUseLargeIslandSplitter` and the 128 threshold are not tied to the
thread count. The remaining places where results are reduced across threads also sort: active
bodies before the update (`QuickSort(active_bodies)`, "Sort to get a deterministic update order")
and CCD bodies by hit fraction.

So **results are independent of thread count by design**, and this spike measured that (1, 2, 3, 4
and 8 threads agree). The caveats are in Jolt's docs and in this spike:

- The API calls must be made in the same order.
- Broad phase queries, the order of `GetActiveBodies`, and listener callback order are not
  deterministic.
- **Buffer limits must never be hit.** The limits are `mMaxBodyPairs`, `mMaxContactConstraints`,
  and the temp allocator. When one is hit, what is dropped depends on the race, as measured above.

## What a three-OS CI check needs

`.github/workflows/spikes.yml` already triggers on `spikes/**`. A proposed job, mirroring
`physics` (not added; workflows were out of scope for this task):

```yaml
  jolt:
    strategy:
      fail-fast: false
      matrix:
        os: [ubuntu-latest, macos-latest, windows-latest]   # macos-latest is arm64: covers x86 vs ARM
    runs-on: ${{ matrix.os }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: npm ci --ignore-scripts --no-audit --no-fund
        working-directory: spikes/jolt
      - run: node buildflags.ts        # records the define probe in the log
        working-directory: spikes/jolt
      # Every build (wasm, wasm-compat, wasm-multithread at 1/2/4/8 threads, compat-mt 4),
      # run twice each, must give the one line in EXPECTED. About 1 minute on 4 vCPUs.
      - run: node jolt.ts --check
        working-directory: spikes/jolt
```

`EXPECTED` holds `bodies=1000 steps=600 mid=40d3b87c end=b9faabbc`. Nothing else is needed:
worker_threads-based pthreads run in Node 24 without flags. On a 2–4 vCPU runner, threads=8
oversubscribes, which is useful because it exercises unusual schedules. If CI disagrees on one OS,
add a `--bodies 200 --steps 60` run that dumps per-step hashes, to find the first divergent step.

## Verdict and next steps

**Three OSes, 2026-12-09**: the `jolt` job of `spikes.yml` (workflow_dispatch run 48219565467 on `claude/eager-lovelace-ndhzlc`) passed on ubuntu-latest (x86-64), macos-latest (arm64) and windows-latest: every build, and the multithread build at 1, 2, 4 and 8 threads, twice each, ended on the line in `EXPECTED` (`bodies=1000 steps=600 mid=40d3b87c end=b9faabbc`). So with the contact buffer not full, the npm build is deterministic across these OSes and thread counts even with `CROSS_PLATFORM_DETERMINISTIC` off. Not tested: browsers, save/restore, a full buffer (known to diverge with threads), scenes with constraints at size.

- The **stock npm build is deterministic** across runs, processes, the wasm/wasm-compat flavours,
  and job-system thread counts 1–8 on one machine, **as long as no internal buffer overflows**.
  The cross-platform flag is OFF. For a single `.wasm` this should not matter, but the three-OS CI
  job has not been run yet.
- Before any backend comparison, decide how to handle overflow. Options: size the caps with a
  margin and keep scenes within them; or build JoltPhysics.js ourselves, which costs an Emscripten
  toolchain in CI. A custom build would expose `mTempAllocatorSize`, return the `Update` error mask
  from `Step`, and could turn on `CROSS_PLATFORM_DETERMINISTIC` (Jolt says it is about 8% slower)
  to also match native Jolt.
- Not tested here: `PhysicsSystem.SaveState/RestoreState` with `StateRecorderImpl`. It is exposed
  in the JS API, and Kiln's `solve` needs it, as the Rapier spike checked. Also untested: browser
  runtimes, and other Node/V8 versions.
