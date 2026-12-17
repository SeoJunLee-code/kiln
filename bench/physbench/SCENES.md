# Physics benchmark scenes (shared spec)

Source of truth: Box2D **v3.2.0** (`git rev-parse HEAD` = `178495ba35695aefe9c321e569d2277f06db3b90`),
cloned by `setup.sh` into `bench/physbench/.deps/box2d`. Line references below are to that checkout:
`main.c` = `benchmark/main.c`, `bm.c` = `shared/benchmarks.c`, `types.c` = `src/types.c`,
`joint.c` = `src/joint.c`. Every engine port (Kiln, Rapier) follows this file. Where a port cannot
match, the port records the difference in its own section below or in its harness header.

## 1. Run protocol (all scenes)

| item | value | ref |
|---|---|---|
| time step | `dt = 1/60` s (float32 `1.0f/60.0f`) | main.c:389 |
| sub-steps | `4` (Box2D "soft step" sub-steps per step) | main.c:390 |
| worker count | Box2D's app sweeps 1..cores; **we use 1 (single thread)** | main.c:357,370 |
| continuous collision | on (`enableContinuous = true`) | main.c:219,369 |
| warm-up | step index 0 is run and **not timed**; steps 1..N-1 are timed as one block | main.c:400,405-419 |
| step count N (total, incl. warm-up) | per scene table below | main.c:158-171 |
| world capacity | `capacityFcn()` set on the world def before create (pre-sizes arrays, no effect on results) | main.c:372-375 |
| sleep | world default is **on** (`types.c:27`); scenes that call `b2World_EnableSleeping(world,false)` turn it off | per scene |
| per-scene step hook | `stepFcn(world, i)` runs **before** `b2World_Step` for step i (rain spawns/destroys there) | main.c:393-396,409-412 |

Box2D reports one number per run: the wall time of steps 1..N-1 (ms), and keeps the min over repeats.

### World / body / shape / joint defaults (apply wherever a scene does not override)

- gravity `(0, -10)`; contactHertz 30; contactDampingRatio 10; contactSpeed 3 m/s;
  maximumLinearSpeed 400 m/s; restitutionThreshold 1 m/s; restitutionIterations 2 (types.c:15-27).
- body: static unless set; enableSleep true; sleepThreshold 0.05 m/s; gravityScale 1; awake (types.c:32-45).
- shape: friction **0.6**, density **1**, restitution **0**, friction mixing `sqrt(fA*fB)`,
  restitution mixing `max` (types.c:61-70, types.h:142-146).
- polygons from `b2MakeBox/b2MakeSquare/b2MakeOffsetBox` have radius 0; `b2MakeSquare(h)` = box of
  half-extent h (geometry.c). Linear slop 0.005 m, speculative distance 0.02 m (constants.h:42,61).
- joints: constraintHertz 60, constraintDampingRatio 2 (joint.c:30-31); revolute default has no
  limit, no spring, no motor unless set (joint.c:88-94).

### Harness CLI convention (every engine harness implements this)

```
<harness> --scene NAME [--base B] [--envs N] [--steps S] [--warm W] [--json]
```
- `--steps S`: total steps simulated, **including** warm-up (default: the scene's Box2D N).
- `--warm W`: number of leading steps not timed (default 1, as Box2D).
- Per-step wall time (ms) is recorded for each timed step (S − W values).
- `--json` prints one JSON object on stdout:
  `{"engine","scene","base","envs","steps","warm","bodies","stepMs":[...],"totalMs","msPerStep","envStepsPerSec","hash","notes"}`.
  `msPerStep` = mean of `stepMs`; `bodies` = all bodies incl. static ground (per env × envs).
- **Final-state hash** (after all S steps): FNV-1a 64-bit (offset `0xcbf29ce484222325`,
  prime `0x100000001b3`), printed as 16 lower-case hex digits, over the bytes of every body in
  creation order (static bodies included), little-endian:
  - Box2D (native/WASM): float32 `x, y` of body origin, then float32 `c, s` of its rotation.
  - Rapier: float64 `translation.x, translation.y, rotation angle` (`body.translation()`, `body.rotation()`).
  - Kiln: whatever raw state Kiln stores for position and rotation, in creation order (document it).
  Hashes are only compared within one engine (determinism), never across engines.
- `--envs N` (only with `--scene small`): N independent worlds, each one small-env scene, stepped
  round-robin in one thread (`for step: for env: step(env)`). Report `envStepsPerSec` =
  N × timed steps / timed wall seconds. Hash = FNV-1a over all envs in env order.

## 2. Box2D scenes

Step counts N: compounds 500, joint_grid 500, junkyard 800, large_pyramid 500, many_pyramids 200,
rain 1000, smash 300, spinner 500, tumbler 750, washer 500 (main.c:158-167). Release-build values
(`BENCHMARK_DEBUG = 0`, bm.c:14-18) are the ones below.

### large_pyramid (bm.c:102-158), N = 500, sleep **off** (bm.c:118)
- ground: static body at `(0, -1)` with box half-extents `(100, 1)` (bm.c:123-129), friction 0.6.
- boxes: `baseCount = 100`, half-extent `a = 0.5` (`b2MakeSquare(0.5)` → 1×1 box), density 1,
  friction 0.6, dynamic (bm.c:120,132-140).
- placement, `shift = a`: for `i in 0..base-1`: `y = (2i+1)·shift`; for `j in i..base-1`:
  `x = (i+1)·shift + 2(j−i)·shift − a·base` (bm.c:144-157). Rows created bottom-up, left-to-right.
- count: base(base+1)/2 = **5050** dynamic + 1 static = 5051 bodies; ~14950 contacts.

### Scaling series (ours, same recipe as large_pyramid)
`--scene large_pyramid --base B` for **B ∈ {10, 20, 40, 70, 100}** → 55, 210, 820, 2485, 5050 boxes
(+1 ground). Ground, box size, placement formula, sleep off, N = 500 all as above. B = 100 must hash
identically to Box2D's own `CreateLargePyramid` (checked by the native harness).

### small (ours, multi-env unit)
`--scene small`: one pyramid with base **10** (55 boxes) built exactly as large_pyramid with B = 10
(same ground `(0,-1)`, half-extents `(100,1)`; same formula), **sleep off**, N = 500 by default.
Used with `--envs N` for N ∈ {1, 100, 1000}.

### many_pyramids (bm.c:184-236, helper bm.c:160-182), N = 200, sleep **off** (bm.c:200)
- `baseCount 10`, `extent 0.5`, `rowCount 20`, `columnCount 20` (bm.c:202-205).
- one static ground body at origin with **20 segment shapes** (two-sided segments, not boxes):
  `groundDeltaY = 2·extent·(base+1) = 11`, `groundWidth = 2·extent·columns·(base+1) = 220`;
  segment i: `(-110, 11i) → (110, 11i)` (bm.c:207-221).
- pyramids: `baseWidth = 2·extent·base = 10`; for row i, column j:
  `centerX = −0.5·groundWidth + j·(baseWidth + 2·extent) + 2·extent` = `−110 + 11j + 1`,
  `baseY = 11i` (bm.c:223-235). Each pyramid (bm.c:160-182): boxes `b2MakeSquare(0.5)`, default
  shape def (density 1, friction 0.6); `y = (2k+1)·extent + baseY`, for `m in k..9`:
  `x = (k+1)·extent + 2(m−k)·extent + centerX − 0.5`.
- count: 400 × 55 = **22000** dynamic + 1 static body (20 shapes).

### joint_grid (bm.c:20-100), N = 500, sleep **off** (bm.c:35)
- `N = 100` → 100×100 bodies; body (k, i) at `(k, −i)` for k (column) outer loop, i (row) inner
  loop (bm.c:55-71). Bodies with `i == 0 && 47 ≤ k ≤ 53` are **static** (7 bodies), the rest dynamic.
- each body: circle radius 0.4 at local origin, density 1, friction 0.6; filter category `2`,
  mask `~2` → **grid circles never collide with each other** (and there is nothing else), so this
  is a pure joint-solver benchmark (bm.c:43-48,75).
- revolute joints, default def (no limit/motor/spring, constraintHertz 60, damping 2):
  if `i > 0`: A = body(k, i−1), B = body(k, i), anchorA local `(0, −0.5)`, anchorB local `(0, 0.5)`;
  if `k > 0`: A = body(k−1, i), B = body(k, i), anchorA `(0.5, 0)`, anchorB `(−0.5, 0)` (bm.c:77-93).
  Joints are created in that order (vertical then horizontal) per body. Collide-connected: off (default).
- count: 10000 bodies (7 static), 9900 + 9900 = **19800** joints.

### smash (bm.c:521-573), N = 300, sleep **on** (default), gravity **(0, 0)** (bm.c:535)
- ram: dynamic box half-extents `(4, 4)` at `(−20, 0)`, linear velocity `(40, 0)`, density **8**
  (bm.c:537-549).
- target: `b2MakeSquare(0.2)` (0.4×0.4), density 1, friction 0.6, bodies created **asleep**
  (`isAwake = false`, bm.c:556); `columns 120`, `rows 80`, `d = 0.4`; for i (column), j (row):
  position `(30 + 0.4i, (j − 40)·0.4)` (bm.c:560-572).
- count: 1 + 9600 = **9601** dynamic, no static bodies.

### spinner (bm.c:390-519), N = 500, sleep **on** (default; spinner body has `enableSleep = false`)
- static ground with a **closed chain loop** (`isLoop = true`) of 360 points on a circle of radius
  40 centered at `(0, 32)`: start `(40,0)`, rotate by `−2π/360` each point, add `(0, 32)`; chain
  friction 0.1 (bm.c:415-441).
- spinner: dynamic body at `(0, 12)`, rounded box `b2MakeRoundedBox(0.4, 20, 0.2)` (half-extents
  0.4×20 plus radius 0.2), friction 0, density 1; revolute joint ground→spinner at the spinner
  origin with motor speed 5 rad/s, maxMotorTorque `FLT_MAX` (bm.c:443-468).
- debris: `2·3038 = 6076` dynamic bodies, density 0.25, friction 0.1, restitution 0.1; shape by
  `i % 3`: 0 → capsule `(−0.25,0)–(0.25,0)` r 0.25; 1 → circle r 0.35; 2 → square half 0.35.
  Grid fill: start `(−23, 2)`, `x += 0.5`, when `x ≥ 23`: `x = −23`, `y += 0.5` (bm.c:470-510).
- count: 1 static + 1 spinner + 6076 = 6078 bodies, 1 joint.

### tumbler (bm.c:575-653), N = 750, sleep **on** (default)
- static ground body at origin, no shapes.
- drum: dynamic body at `(0, 10)`, density **50**, four offset boxes: half `(0.5, 10)` at `(±10, 0)`
  and half `(10, 0.5)` at `(0, ±10)` (bm.c:596-613). Revolute ground→drum, anchorA `(0,10)`,
  anchorB `(0,0)`, motor speed `25°/s = 0.436332 rad/s`, maxMotorTorque `1e8` (bm.c:615-626).
- grains: `gridCount 45` → 2025 dynamic boxes half `(0.125, 0.125)`, density 1, friction 0.6;
  `y0 = −0.2·45 + 10 = 1`; row-major: for i: `x = −9`, for j: position `(x, y)`, `x += 0.4`;
  `y += 0.4` (bm.c:629-652).
- count: 1 static + 1 drum + 2025 = 2027 bodies, 1 joint.

### rain (bm.c:238-388, human.c), N = 1000, sleep **on** (default)
- static ground: one body with `5 × 501` offset boxes of 0.5×0.5 at `x = −125 + 0.5j`, `y = 45r`
  (bm.c:288-316).
- every 8th step (`(step & 7) == 0`, bm.c:362-364) a column of 5 groups (one per row) of 5 ragdoll
  "humans" (11 bodies + 10 revolute joints each; `CreateHuman` in human.c, joint friction 0.05,
  spring 5 Hz, damping 0.5) is spawned; after 40 columns the oldest column is destroyed and
  respawned (bm.c:366-384). Up to 1000 humans = 11000 bodies.
- Port status: **native Box2D only** (ragdoll geometry lives in human.c; not ported to Rapier/Kiln).

### compounds, junkyard, washer, sleep (bm.c:655-1150)
Run natively by the Box2D harness through Box2D's own `Create*` functions for cross-check only; not
ported. queries / tree_cast / tile_world are query benchmarks and are not run.

## 3. Run matrix (run.ts)

| case id | scene | steps (total, 1 untimed) | why |
|---|---|---:|---|
| pyramid-b10/20/40/70/100 | large_pyramid `--base B` | 500 | Box2D's count |
| many_pyramids, joint_grid, smash, spinner, tumbler, rain | as named | 200, 500, 300, 500, 750, 1000 | Box2D's counts |
| small-e1 | small, envs 1 | 500 | |
| small-e100 | small, envs 100 | 100 | shortened: Rapier ≈ 18 ms per round |
| small-e1000 | small, envs 1000 | 30 | shortened: Rapier ≈ 200 ms per round; keeps a full run < 30 min |

`--quick` uses base 10/40/100 at 60 steps, joint_grid 30, tumbler 60, envs 1/100/1000 at 100/20/6 steps.
Multi-env runs are short, so their numbers include the first-contact transient of the pyramids;
the 1000-env number is a throughput figure, not a settled-state one.

Engines and what each one runs: box2d-native (all cases; named scenes via Box2D's own `Create*`
functions, the pyramid series and `small` via a parametric copy that hashes identically to
`CreateLargePyramid` at base 100), box2d-ref (Box2D's own `benchmark` app, `-t=1 -w=1 -r=1`, only the
unmodified scenes at Box2D's step counts: timing cross-check), box2d-wasm (pyramids, small up to 128
envs, many_pyramids, joint_grid, smash, tumbler), rapier / rapier-det (every scene except rain).

## 4. Port notes (Rapier 2D 0.21.0)

See the header of `rapier.ts` for the exact mapping. Summary:
- Rapier has no Box2D "soft step"; it uses a PGS/TGS-soft solver with `numSolverIterations`
  (default 4) plus internal PGS iterations. We set `numSolverIterations = 4` (Box2D sub-steps = 4)
  and leave other params at defaults. Gravity, dt, friction, density, restitution as above.
- Friction mixing: Box2D uses `sqrt(fA·fB)`. Rapier has Average/Min/Multiply/Max. In every ported
  scene the two frictions of a pair are either equal or one of them is 0 (spinner bar), and for those
  `Min` equals `sqrt(fA·fB)` exactly, so every collider uses `frictionCombineRule = Min`.
  Restitution: Box2D `max` → Rapier `restitutionCombineRule = Max`.
- Sleep: Rapier sleeping is per-body (`canSleep`); scenes with Box2D sleep off set `canSleep(false)`
  on every body.
- CCD: Box2D continuous is on for dynamic-vs-static only; Rapier CCD is off by default and left off.
- Joints (joint_grid, spinner, tumbler): Rapier impulse revolute joints are rigid constraints solved
  by the same TGS-soft iterations; Box2D's are soft (60 Hz, damping ratio 2). Motors: Box2D
  `maxMotorTorque` 1e8 / FLT_MAX → Rapier `configureMotorVelocity(speed, 1e6)` with no force cap
  (checked: drum reaches 0.43633 rad/s for a 0.436332 target).
- joint_grid collision filter: Box2D category 2 / mask ~2 → Rapier groups `(0x0002 << 16) | 0xFFFD`.
- spinner: Box2D's one-sided closed chain → Rapier two-sided closed `polyline` (same 360 points);
  Box2D capsules lie along x, Rapier's along y → collider rotated by π/2; rounded box →
  `roundCuboid(0.4, 20, 0.2)`.
- smash: targets created with `setSleeping(true)` (Box2D `isAwake = false`), gravity 0.
- rain: not ported (ragdolls from human.c).
- Hash input differs by design (float64 x, y, angle), so Rapier and Box2D hashes are never compared.
- Packages: the `-compat` builds (wasm embedded, load in plain Node). The non-compat
  `@dimforge/rapier2d` does not load in Node 24 (see BLOCKED.md); it runs the same Rust code.

## 5. Port notes (box2d3-wasm 7.0.1)

- Wraps Box2D main `1b7aa84` (v3.3 development, per its README), not the v3.2.0 tag; Emscripten
  `deluxe` build (wasm SIMD128 + pthreads) with `workerCount = 1` and no task system → single thread.
- Scenes are written against the same C API with the same float32 inputs, so the final hashes are
  expected to equal native v3.2.0's when the solver is bit-identical across the two versions and
  across x64-AVX2 vs wasm-SIMD128 (report.ts prints "native = wasm" per case).
- B2_MAX_WORLDS is 128 in this build, so `small` with 1000 envs cannot run (BLOCKED.md).
