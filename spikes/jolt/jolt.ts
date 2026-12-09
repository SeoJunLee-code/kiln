// Is Jolt Physics (JoltPhysics.js, npm jolt-physics) deterministic enough for Kiln?
// One scene: a static floor with four walls, N dynamic boxes and spheres dropped in layers so they
// pile up with many contacts, and a few distance constraints that chain neighbours together.
// Step a fixed number of 1/60 s steps, then hash every body's position, rotation, velocities and
// awake flag by exact float32 bit patterns (FNV-1a), as spikes/physics/rapier.ts does.
//
//   node jolt.ts                         one run: --build wasm --threads 1 --bodies 1000 --steps 600
//   node jolt.ts --build wasm-multithread --threads 4 --runs 2
//   node jolt.ts --check                 the matrix below, compared with EXPECTED (exit 1 on mismatch)
//   node jolt.ts --write                 record this machine's matrix as EXPECTED
//
// --threads T is the total thread count: the main thread plus T-1 job-system workers
// (JoltSettings.mMaxWorkerThreads = T-1). JoltInterface caps workers at
// hardware_concurrency()-1 and 16; navigator.hardwareConcurrency is raised to 64 below so that
// the cap is only 16 and T=8 really means 7 workers even on a 4-core CI runner.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name: string, def: string): string => {
  const i = args.indexOf('--' + name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
};
const flag = (name: string): boolean => args.includes('--' + name);

// Before any Jolt module loads: lift the hardware_concurrency()-1 cap on job-system workers.
Object.defineProperty(globalThis.navigator, 'hardwareConcurrency', { value: 64, configurable: true });

const BUILDS = ['wasm', 'wasm-compat', 'wasm-multithread', 'wasm-compat-multithread', 'asm'] as const;
type Build = typeof BUILDS[number];

// deno-lint-ignore no-explicit-any
type JoltModule = any;
const modules = new Map<Build, JoltModule>();
async function load(build: Build): Promise<JoltModule> {
  if (!modules.has(build)) {
    const mod = await import('jolt-physics/' + build);
    modules.set(build, await mod.default());
  }
  return modules.get(build);
}

function fnv(bytes: Uint8Array, h = 0x811c9dc5): number {
  for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
const hex = (h: number): string => h.toString(16).padStart(8, '0');

interface Result {
  hash: string; mid: string; msMedian: number; msMean: number; workers: number;
  awake: number; maxY: number; // sanity: is it a pile, still moving or asleep?
}

const LAYER_STATIC = 0, LAYER_MOVING = 1;

function simulate(Jolt: JoltModule, threads: number, bodies: number, steps: number,
  contacts: number): Result {
  // Collision layers: the usual two-layer setup from the JoltPhysics.js examples.
  const pairFilter = new Jolt.ObjectLayerPairFilterTable(2);
  pairFilter.EnableCollision(LAYER_STATIC, LAYER_MOVING);
  pairFilter.EnableCollision(LAYER_MOVING, LAYER_MOVING);
  const bpStatic = new Jolt.BroadPhaseLayer(0), bpMoving = new Jolt.BroadPhaseLayer(1);
  const bpInterface = new Jolt.BroadPhaseLayerInterfaceTable(2, 2);
  bpInterface.MapObjectToBroadPhaseLayer(LAYER_STATIC, bpStatic);
  bpInterface.MapObjectToBroadPhaseLayer(LAYER_MOVING, bpMoving);
  const settings = new Jolt.JoltSettings();
  settings.mObjectLayerPairFilter = pairFilter;
  settings.mBroadPhaseLayerInterface = bpInterface;
  settings.mObjectVsBroadPhaseLayerFilter = new Jolt.ObjectVsBroadPhaseLayerFilterTable(bpInterface, 2, pairFilter, 2);
  settings.mMaxWorkerThreads = threads - 1;
  settings.mMaxBodies = Math.max(1024, bodies + 16);
  settings.mMaxBodyPairs = 65536 * 2;
  settings.mMaxContactConstraints = contacts;
  const jolt = new Jolt.JoltInterface(settings);
  Jolt.destroy(settings);
  const system = jolt.GetPhysicsSystem();
  const bi = system.GetBodyInterface();

  const v3 = (x: number, y: number, z: number) => new Jolt.Vec3(x, y, z);
  const r3 = (x: number, y: number, z: number) => new Jolt.RVec3(x, y, z);
  const identity = new Jolt.Quat(0, 0, 0, 1);
  const addStatic = (hx: number, hy: number, hz: number, x: number, y: number, z: number): void => {
    const he = v3(hx, hy, hz), pos = r3(x, y, z);
    const cs = new Jolt.BodyCreationSettings(new Jolt.BoxShape(he, 0.05), pos, identity, Jolt.EMotionType_Static, LAYER_STATIC);
    const body = bi.CreateBody(cs);
    bi.AddBody(body.GetID(), Jolt.EActivation_DontActivate);
    Jolt.destroy(cs); Jolt.destroy(he); Jolt.destroy(pos);
  };

  // Layers of side x side bodies on a 1 m grid inside walls, so the pile is several bodies deep.
  const side = Math.max(10, Math.ceil(Math.sqrt(bodies / 8)));
  const half = side * 0.5 + 0.5;
  addStatic(half + 10, 0.5, half + 10, 0, -0.5, 0);
  for (const [x, z, hx, hz] of [[-half - 0.5, 0, 0.5, half + 1], [half + 0.5, 0, 0.5, half + 1],
    [0, -half - 0.5, half + 1, 0.5], [0, half + 0.5, half + 1, 0.5]]) addStatic(hx, 6, hz, x, 6, z);

  let seed = 12345;
  const next = (): number => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const list: JoltModule[] = [];
  for (let i = 0; i < bodies; i++) {
    const layer = Math.floor(i / (side * side)), cell = i % (side * side);
    const x = (cell % side) - side / 2 + 0.5 + (next() - 0.5) * 0.2;
    const z = Math.floor(cell / side) - side / 2 + 0.5 + (next() - 0.5) * 0.2;
    const y = 1 + layer * 1.1 + next() * 0.1;
    let shape;
    if (i % 3 === 0) shape = new Jolt.SphereShape(0.25 + next() * 0.2);
    else {
      const he = v3(0.2 + next() * 0.2, 0.2 + next() * 0.2, 0.2 + next() * 0.2);
      shape = new Jolt.BoxShape(he, 0.05);
      Jolt.destroy(he);
    }
    const pos = r3(x, y, z);
    const axis = v3(next() - 0.5, next() - 0.5 + 1e-3, next() - 0.5);
    const rot = Jolt.Quat.prototype.sRotation(axis.Normalized(), next() * 6.28);
    const cs = new Jolt.BodyCreationSettings(shape, pos, rot, Jolt.EMotionType_Dynamic, LAYER_MOVING);
    cs.mFriction = 0.6;
    cs.mRestitution = 0.2;
    const body = bi.CreateBody(cs);
    const w = v3(next() * 6 - 3, next() * 6 - 3, next() * 6 - 3);
    body.SetAngularVelocity(w);
    bi.AddBody(body.GetID(), Jolt.EActivation_Activate);
    Jolt.destroy(cs); Jolt.destroy(pos); Jolt.destroy(axis); Jolt.destroy(w);
    list.push(body);
  }
  // A few constraints: chain every 25th body to its grid neighbour (same layer, next cell).
  for (let i = 0; i + 1 < bodies; i += 25) {
    const a = list[i], b = list[i + 1];
    const cs = new Jolt.DistanceConstraintSettings();
    cs.mPoint1 = a.GetPosition();
    cs.mPoint2 = b.GetPosition();
    system.AddConstraint(cs.Create(a, b));
    Jolt.destroy(cs);
  }
  Jolt.destroy(identity);

  const state = new Float32Array(bodies * 14);
  const hashState = (): string => {
    for (let i = 0; i < bodies; i++) {
      const b = list[i], o = i * 14;
      const p = b.GetPosition(); state[o] = p.GetX(); state[o + 1] = p.GetY(); state[o + 2] = p.GetZ();
      const q = b.GetRotation(); state[o + 3] = q.GetX(); state[o + 4] = q.GetY(); state[o + 5] = q.GetZ(); state[o + 6] = q.GetW();
      const v = b.GetLinearVelocity(); state[o + 7] = v.GetX(); state[o + 8] = v.GetY(); state[o + 9] = v.GetZ();
      const w = b.GetAngularVelocity(); state[o + 10] = w.GetX(); state[o + 11] = w.GetY(); state[o + 12] = w.GetZ();
      state[o + 13] = b.IsActive() ? 1 : 0;
    }
    return hex(fnv(new Uint8Array(state.buffer)));
  };

  const times: number[] = [];
  let mid = '';
  for (let s = 0; s < steps; s++) {
    const t0 = performance.now();
    jolt.Step(1 / 60, 1);
    times.push(performance.now() - t0);
    if (s + 1 === steps >> 1) mid = hashState();
  }
  const hash = hashState();
  let awake = 0, maxY = -Infinity;
  for (let i = 0; i < bodies; i++) { awake += state[i * 14 + 13]; maxY = Math.max(maxY, state[i * 14 + 1]); }
  // Also deletes the layer tables and filters it was given and joins the job-system workers.
  Jolt.destroy(jolt);
  Jolt.destroy(bpStatic); Jolt.destroy(bpMoving);
  times.sort((x, y) => x - y);
  return {
    hash, mid,
    msMedian: times[times.length >> 1],
    msMean: times.reduce((x, y) => x + y, 0) / times.length,
    workers: Math.min(64 - 1, threads - 1, 16),
    awake, maxY,
  };
}

// The configurations --check and --write cover. Single-thread builds take --threads 1 only
// (there is no job system worker to start); multithread builds are tried at 1, 2, 4, 8.
const MATRIX: [Build, number][] = [
  ['wasm', 1], ['wasm-compat', 1],
  ['wasm-multithread', 1], ['wasm-multithread', 2], ['wasm-multithread', 4], ['wasm-multithread', 8],
  ['wasm-compat-multithread', 4],
];

const bodies = Number(opt('bodies', '1000'));
const steps = Number(opt('steps', '600'));
const contacts = Number(opt('contacts', '10240'));
const runs = Number(opt('runs', '1'));

if (flag('check') || flag('write')) {
  // Every configuration, run twice in this process, must give one and the same line: the
  // claim under test is that the result depends on neither the build nor the thread count.
  const seen = new Set<string>();
  for (const [build, threads] of MATRIX) {
    const Jolt = await load(build);
    for (let r = 0; r < 2; r++) {
      const res = simulate(Jolt, threads, bodies, steps, contacts);
      const line = `bodies=${bodies} steps=${steps} mid=${res.mid} end=${res.hash}`;
      console.log(`build=${build} threads=${threads} run=${r + 1} ${line} awake=${res.awake} ms/step=${res.msMedian.toFixed(2)}`);
      seen.add(line);
    }
  }
  const file = join(HERE, 'EXPECTED');
  const [only] = seen;
  if (flag('write')) {
    if (seen.size !== 1) throw new Error(`configurations disagree (${seen.size} distinct results); not writing EXPECTED`);
    writeFileSync(file, only + '\n');
    console.log('wrote EXPECTED: ' + only);
  } else {
    const expected = existsSync(file) ? readFileSync(file, 'utf8').trim() : '(missing)';
    const ok = seen.size === 1 && only === expected;
    if (seen.size !== 1) console.log(`FAIL: ${seen.size} distinct results across builds, thread counts and runs`);
    else if (!ok) console.log(`FAIL: all configurations agree on\n  ${only}\nbut EXPECTED is\n  ${expected}`);
    else console.log(`OK: ${MATRIX.length} configurations x 2 runs all match EXPECTED (${only})`);
    process.exitCode = ok ? 0 : 1;
  }
} else {
  const build = opt('build', 'wasm') as Build;
  if (!BUILDS.includes(build)) throw new Error('unknown build ' + build);
  const threads = Number(opt('threads', '1'));
  const Jolt = await load(build);
  for (let r = 0; r < runs; r++) {
    const res = simulate(Jolt, threads, bodies, steps, contacts);
    console.log(`build=${build} threads=${threads} workers=${res.workers} bodies=${bodies} steps=${steps} ` +
      `contacts=${contacts} run=${r + 1} mid=${res.mid} end=${res.hash} awake=${res.awake} maxY=${res.maxY.toFixed(2)} ` +
      `ms/step median=${res.msMedian.toFixed(2)} mean=${res.msMean.toFixed(2)}`);
  }
}
// Emscripten's pthread pool keeps worker_threads alive; leave explicitly.
process.exit(process.exitCode ?? 0);
