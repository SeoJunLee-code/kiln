// Kiln side of the physics throughput benchmark (bench/physbench/SCENES.md is the scene spec).
// Each Box2D scene is written as a Kiln 2D scene text (world physics=rapier, no eye) and run
// through Kiln's own `step`, so the time is what a Kiln game pays: Rapier's step plus Kiln's layer
// (syncing entities and bodies, fixed-point mirrors, the 2D plane fix-up of src/flat.ts).
//
//   node bench/physbench/kiln.ts --scene NAME [--base B] [--envs N] [--steps S] [--warm W] [--json] [--check-det] [--per-step] [--solver-steps]
//   bench/physbench/kiln-runall.sh     every run, 3 repeats, into results/kiln-<date>.jsonl (~30 min)
//
// Scenes: large_pyramid (--base, default 100), small (= large_pyramid base 10), many_pyramids,
// smash, spinner, tumbler, joint_grid_tree (NOT joint_grid: see below), game (a Kiln game without
// a physics backend: examples/gauntlet.kiln with its input), and joint_grid / rain, which only
// print why they are not ported ("Kiln에 없음").
//
// Timing follows SCENES.md: --steps S is the total including the --warm W untimed leading steps
// (default 1: Kiln's first step also creates every Rapier body). Each timed step is one Kiln
// `step(w)`; "solverMs" is the time inside Rapier's own `PhysicsPipeline.step` (the backend's raw
// call, timed by wrapping the backend world before src/flat.ts wraps it), "kilnMs" the rest of the tick.
//
// Hashes. `kilnHash` is Kiln's own state hash (src/sim.ts `hash`: the serialized scene plus the
// backend's hash of every dynamic body's 32-bit state). `hash` is the cross-harness FNV-1a 64 of
// SCENES.md: for every body in Kiln's creation order (link.kinds: entity id order; static bodies
// included), little-endian float64 x, y, qz, qw, as the backend holds them (32-bit floats widened):
// the body centre in Kiln's own frame (y grows DOWN, so it is Box2D's -y) and the rotation quaternion's
// z and w (no atan2: JS transcendental functions are not bit-identical across OSes, e.g. Apple arm64). For `game` (no backend) it is every entity with pos, in id order: float64 x, y of its
// fixed-point pos (corner, /65536) and angle 0. Hashes are only compared within one engine.
import { execSync, spawnSync } from 'node:child_process';
import { readFileSync, writeSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseScene } from '../../src/scene.ts';
import { hash as kilnHash, parseInput, step } from '../../src/sim.ts';
import type { InputScript } from '../../src/sim.ts';
import { freeLink, loadBackend } from '../../src/physics.ts';
import type { Backend, BackendWorld, Link } from '../../src/physics.ts';
import type { World } from '../../src/world.ts';
import { ONE } from '../../src/fx.ts';
// Parts `kiln run` loads (src/run.ts): round.ts handles `rot` (the spinner's walls and capsules).
import '../../src/round.ts';
import { SCENES, type Built } from './kiln-scenes.ts';

const arg = (name: string, def?: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? def : process.argv[i + 1];
};
const flag = (name: string): boolean => process.argv.includes(`--${name}`);

const sceneName = arg('scene') ?? 'small';
// A real game (s2race) needs the parts `kiln run` loads (timers, races, ...); the benchmark scenes are run without them.
if (sceneName === 's2race') await import('../../src/run.ts');
const spec = SCENES[sceneName];
if (!spec) { console.error(`unknown scene '${sceneName}'; known: ${Object.keys(SCENES).join(' ')}`); process.exit(2); }
const base = +(arg('base') ?? spec.base ?? 0);
const envs = +(arg('envs') ?? 1);
const steps = +(arg('steps') ?? spec.steps);
const warm = +(arg('warm') ?? 1);
// --backend box2d: the same scene on the 2D box2d backend (the scene text's physics=rapier is swapped); --threads K for its K-thread step.
// --backend default: the scene with no backend named (the text's physics=rapier is taken out), which a 2D scene runs on box2d;
// --build compat: the box2d (or box3d) build without threads (what a page that is not cross-origin isolated runs, and
// what a built 3D game ships).
const backendArg = arg('backend') ?? 'rapier';
const backendName = backendArg === 'default' ? 'box2d' : backendArg;
if (arg('threads')) process.env.KILN_PHYS_THREADS = arg('threads');
if (arg('build')) process.env.KILN_BOX2D_BUILD = process.env.KILN_BOX3D_BUILD = arg('build');
const sha = (() => { try { return execSync('git rev-parse HEAD', { cwd: new URL('../..', import.meta.url) }).toString().trim(); } catch { return 'unknown'; } })();

if (spec.missing) {
  // Not ported: say exactly what Kiln's scene language lacks.
  console.log(JSON.stringify({ engine: 'kiln', scene: sceneName, ported: false, missing: spec.missing, kilnSha: sha }));
  process.exit(0);
}

// ---- the backend, its version, and the settings Kiln leaves it with -----------------------------
const RAPIER_URL = new URL('../../backends/rapier/node_modules/@dimforge/rapier3d-deterministic-compat/dist/rapier.mjs', import.meta.url);
let solverAcc = 0;
let backendInfo: Record<string, unknown> = { name: 'none' };
if (spec.physics) {
  await loadBackend(backendName);
  // The same module instance src/physics.ts loaded (same URL), so `create` can be wrapped here:
  // timing only, nothing about the world changes.
  const be = (await import(`../../backends/${backendName}/index.ts`)).default as Backend;
  const create = be.create.bind(be);
  be.create = (g: number[], dt: number): BackendWorld => {
    const w = create(g, dt), raw = w.step.bind(w);
    w.step = (): void => { const t = performance.now(); raw(); solverAcc += performance.now() - t; };
    return w;
  };
  backendInfo = backendName === 'rapier' ? await readSettings() : { name: backendName, threads: Number(process.env.KILN_PHYS_THREADS ?? 1) };
}

/** Rapier's settings as Kiln leaves them: read from a world made the way the backend makes one (backends/rapier/index.ts `create`). */
async function readSettings(): Promise<Record<string, unknown>> {
  const R = (await import(RAPIER_URL.href)) as any;
  const pkg = JSON.parse(readFileSync(new URL('../../backends/rapier/node_modules/@dimforge/rapier3d-deterministic-compat/package.json', import.meta.url), 'utf8'));
  const world = new R.World({ x: 0, y: 10, z: 0 });
  world.timestep = 1 / 60;
  const ip = world.integrationParameters, rb = R.RigidBodyDesc.dynamic(), cd = R.ColliderDesc.cuboid(0.5, 0.5, 0.5);
  const rule = (v: number): string => R.CoefficientCombineRule[v] ?? String(v);
  const s = {
    name: 'rapier', package: pkg.name, version: pkg.version, wasmVersion: typeof R.version === 'function' ? R.version() : undefined,
    dt: ip.dt, numSolverIterations: ip.numSolverIterations, numInternalPgsIterations: ip.numInternalPgsIterations,
    maxCcdSubsteps: ip.maxCcdSubsteps, lengthUnit: ip.lengthUnit, normalizedAllowedLinearError: ip.normalizedAllowedLinearError,
    normalizedPredictionDistance: ip.normalizedPredictionDistance, contact_erp: ip.contact_erp,
    bodyCanSleepDefault: rb.canSleep, bodyCcdDefault: rb.ccdEnabled,
    frictionCombineDefault: rule(cd.frictionCombineRule), restitutionCombineDefault: rule(cd.restitutionCombineRule),
    // What backends/rapier/index.ts changes from those defaults (read from the source, not patched):
    kilnOverrides: [
      'index.ts:362 world.timestep = 1/hz (only integration parameter set)',
      'index.ts:144 dynamic bodies: setSoftCcdPrediction(1); setCcdEnabled(true) only with rigid ccd=1 (index.ts:148)',
      'index.ts:152 restitution combine Max; friction combine left at default (Average); solid/tiles friction fixed 0.5 (src/rigid.ts:125)',
      'index.ts:149 2D: enabledRotations(false,false,true); src/flat.ts: boxes 1024 deep along z, density scaled so mass = w·h·d·density; z drift put back after each step',
      'sleeping: never turned off by Kiln (no setCanSleep); Kiln has no scene setting for it',
      'joint motor: configureMotorVelocity(speed, 1e4) + setMotorMaxForce(power) (index.ts:194-195); power is fixed-point, < 32768',
      'no substeps: one Rapier step per Kiln tick',
    ],
  };
  world.free();
  return s;
}

// ---- running ------------------------------------------------------------------------------------
const fnv64 = (): { add(x: number): void; hex(): string } => {
  let h = 0xcbf29ce484222325n;
  const buf = new DataView(new ArrayBuffer(8));
  return {
    add(x: number): void {
      buf.setFloat64(0, x, true);
      for (let i = 0; i < 8; i++) { h ^= BigInt(buf.getUint8(i)); h = (h * 0x100000001b3n) & 0xffffffffffffffffn; }
    },
    hex: (): string => h.toString(16).padStart(16, '0'),
  };
};
const OUT = new Float64Array(13);
function bodyHash(ws: World[]): string {
  const f = fnv64();
  for (const w of ws) {
    const link = w.link as Link | undefined;
    if (link) {
      for (const id of link.kinds.keys()) {
        link.world.read(id, OUT);
        f.add(OUT[0]); f.add(OUT[1]); f.add(OUT[5]); f.add(OUT[6]);
      }
    } else {
      for (const id of w.query('pos')) { const p = w.get(id, 'pos')!; f.add((p.x as number) / ONE); f.add((p.y as number) / ONE); f.add(0); }
    }
  }
  return f.hex();
}

function make(): { built: Built; world: World; input?: InputScript } {
  const built = spec.build(base);
  const world = parseScene(backendArg === 'default' ? built.text.replace(/ physics=rapier/, '') : built.text.replace(/physics=rapier/, `physics=${backendName}`)).world;
  if (world.physics !== backendName) throw new Error(`the scene runs on '${world.physics}', not ${backendName}`);
  return { built, world, input: built.input ? parseInput(built.input) : undefined };
}

interface Run {
  stepMs: number[]; solverMs: number[]; buildMs: number; warmMs: number; totalMs: number; kilnHash: string; hash: string;
  bodies: number; dynamic: number; joints: number; asleep: number; mem: Record<string, number>; memBuilt: Record<string, number>; built: Built;
}
const mb = (): Record<string, number> => {
  const m = process.memoryUsage();
  return { rssMB: +(m.rss / 2 ** 20).toFixed(1), heapUsedMB: +(m.heapUsed / 2 ** 20).toFixed(1), externalMB: +(m.external / 2 ** 20).toFixed(1), arrayBuffersMB: +(m.arrayBuffers / 2 ** 20).toFixed(1) };
};

// KILN_BENCH_PROGRESS=1 (the gate, bench/physbench/child.ts): `tick N` on stderr after each step, written at once,
// so a run killed at the gate's time limit says how far it got.
const PROGRESS = !!process.env.KILN_BENCH_PROGRESS;
const progress = (s: number) => { if (PROGRESS) writeSync(2, `tick ${s + 1}\n`); };

function run(): Run {
  const t0 = performance.now();
  const made: { world: World; input?: InputScript }[] = [];
  let built!: Built;
  for (let e = 0; e < envs; e++) { const m = make(); built = m.built; made.push(m); }
  const buildMs = performance.now() - t0;
  const memBuilt = mb();
  // Warm-up: the first step makes Rapier's bodies and joints.
  const t1 = performance.now();
  for (let s = 0; s < warm; s++) { for (const m of made) step(m.world, m.input); progress(s); }
  const warmMs = performance.now() - t1;
  const stepMs: number[] = [], solverMs: number[] = [];
  const t2 = performance.now();
  for (let s = warm; s < steps; s++) {
    const before = solverAcc, t = performance.now();
    for (const m of made) step(m.world, m.input);
    stepMs.push(performance.now() - t);
    solverMs.push(solverAcc - before);
    progress(s);
  }
  const totalMs = performance.now() - t2;
  const ws = made.map((m) => m.world);
  const hashes = ws.map((w) => kilnHash(w));
  const link = ws[0].link as Link | undefined;
  let dynamic = 0, asleep = 0, bodies = 0, joints = 0;
  if (link) for (const w of ws) {
    const l = w.link as Link;
    bodies += l.kinds.size; joints += l.joints.size;
    for (const [id, k] of l.kinds) if (k === 'dynamic') { dynamic++; if (l.world.asleep(id)) asleep++; }
  }
  else bodies = ws.reduce((n, w) => n + w.query('pos').length, 0);
  const res: Run = {
    stepMs, solverMs, buildMs, warmMs, totalMs, bodies, dynamic, joints, asleep, built, memBuilt, mem: mb(),
    // One env: Kiln's hash. Several: FNV over the env hashes in order, and every env must agree (same scene, same input).
    kilnHash: hashes.length === 1 ? hashes[0] : (new Set(hashes).size === 1 ? 'all-equal:' : 'DIFFER:') + hashes[0],
    hash: bodyHash(ws),
  };
  for (const w of ws) if (w.link) freeLink(w);
  return res;
}

const pct = (xs: number[], p: number): number => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
const r4 = (x: number): number => +x.toFixed(4);

function report(r: Run, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const kiln = r.stepMs.map((t, i) => t - r.solverMs[i]);
  const timed = steps - warm;
  return {
    engine: 'kiln', scene: sceneName, base: base || undefined, envs, steps, warm, kilnSha: sha, node: process.version,
    backend: backendInfo,
    bodies: r.bodies, dynamicBodies: r.dynamic, joints: r.joints, asleepAtEnd: r.asleep,
    msPerStep: r4(mean(r.stepMs)), totalMs: r4(r.totalMs),
    summary: { median: r4(pct(r.stepMs, 0.5)), p10: r4(pct(r.stepMs, 0.1)), p90: r4(pct(r.stepMs, 0.9)), mean: r4(mean(r.stepMs)), max: r4(Math.max(...r.stepMs)) },
    solverMs: { median: r4(pct(r.solverMs, 0.5)), mean: r4(mean(r.solverMs)) },
    kilnLayerMs: { median: r4(pct(kiln, 0.5)), mean: r4(mean(kiln)) },
    envStepsPerSec: r4((envs * timed) / (r.totalMs / 1000)),
    buildMs: r4(r.buildMs), warmMs: r4(r.warmMs), memAfterBuild: r.memBuilt, memAtEnd: r.mem,
    hash: r.hash, kilnHash: r.kilnHash,
    ported: r.built.approx.length ? 'approx' : 'yes', deviations: r.built.approx, notes: r.built.notes,
    // Per timed step (per round of all envs with --envs): SCENES.md asks for the list with --json.
    ...(flag('json') || flag('per-step') ? { stepMs: r.stepMs.map(r4) } : {}),
    // --solver-steps: the backend's own share of each timed step (backend.ts layer splits Kiln's tick).
    ...(flag('solver-steps') ? { solverStepMs: r.solverMs.map(r4) } : {}),
    ...extra,
  };
}

if (flag('check-det')) {
  // Two separate processes and a second fresh world in this one: all final hashes must agree.
  const first = run(), again = run();
  const args = process.argv.slice(2).filter((a) => a !== '--check-det');
  const child = (): { hash: string; kilnHash: string } => {
    const out = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...args, '--json'], { encoding: 'utf8', maxBuffer: 1 << 26 });
    if (out.status !== 0) throw new Error(out.stderr);
    return JSON.parse(out.stdout.trim().split('\n').pop()!);
  };
  const a = child(), b = child();
  const all = [first, again, a, b];
  const det = {
    sameProcessFresh: { hash: [first.hash, again.hash], kilnHash: [first.kilnHash, again.kilnHash] },
    childProcesses: { hash: [a.hash, b.hash], kilnHash: [a.kilnHash, b.kilnHash] },
    identical: new Set(all.map((r) => r.hash)).size === 1 && new Set(all.map((r) => r.kilnHash)).size === 1,
  };
  console.log(JSON.stringify(report(first, { determinism: det })));
  process.exit(det.identical ? 0 : 1);
}

const r = run();
const out = report(r);
if (flag('json')) console.log(JSON.stringify(out));
else {
  const s = out.summary as Record<string, number>;
  console.log(`${sceneName}${base ? ` base=${base}` : ''} envs=${envs}: ${out.bodies} bodies, ${out.joints} joints, median ${s.median} ms/step (solver ${(out.solverMs as any).median}, kiln ${(out.kilnLayerMs as any).median}), ${out.envStepsPerSec} env-steps/s, hash ${out.hash} kiln ${out.kilnHash}`);
}
// The box3d backend runs Emscripten pthreads, which keep the event loop alive.
process.exit(0);
