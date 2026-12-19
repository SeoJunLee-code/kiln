// 3D backend harness (docs/EXP-PHYS3D-2026-12-19.ko.md): one scene of scenes3d.ts on one backend, one process.
//
//   node bench/physbench/phys3d.ts --engine rapier3d|box3d|jolt --scene ID [--threads K] [--json]
//   node bench/physbench/phys3d.ts --spec ID FILE          write the scene for the native reference drivers
//
// Box3D and Jolt are the WASM builds in phys3d/wasm/ (build3d.sh; SIMD128 + pthreads), driven through the flat
// ABI of phys3d/box3d_kiln.c and jolt_kiln.cpp. Rapier 3D is Kiln's backend package today,
// @dimforge/rapier3d-deterministic-compat 0.21.0, through its JS API (no threaded step: --threads must be 1).
// Each backend runs at its own defaults with dt = 1/60: Box3D 4 sub-steps (its benchmark/main.c), Jolt 1 collision
// step (10 velocity / 2 position iterations), Rapier 4 solver iterations. Hash = FNV-1a 64 over the float32 position
// and rotation (x, y, z, w) of every body in creation order. One JSON line out, as common.ts run() writes it.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Fnv64, run, type Args, type Engine } from './common.ts';
import { DT, Pacer, SCENES3, encode, type Scene3 } from './scenes3d.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };

if (argv[0] === '--spec') {
  writeFileSync(argv[2], encode(SCENES3[argv[1]]()));
  process.exit(0);
}

const engine = opt('--engine') ?? 'box3d';
const sceneId = opt('--scene') ?? 'large_pyramid';
const threads = Number(opt('--threads') ?? 1);
if (!SCENES3[sceneId]) { process.stderr.write(`phys3d: no scene ${sceneId}\n`); process.exit(2); }
const scene: Scene3 = SCENES3[sceneId]();

// Mean height of the dynamic bodies at the end: not part of the gate, a check that every backend simulated the same
// scene (a pile that fell through the floor or blew apart shows here, and would make its times meaningless).
let meanY = NaN;
function hashOf(xs: Float32Array): string {
  const h = new Fnv64();
  for (let i = 0; i < xs.length; i++) h.f32(xs[i]);
  let y = 0, n = 0;
  scene.bodies.forEach((b, i) => { if (b.kind === 2) { y += xs[7 * i + 1]; n++; } });
  meanY = Math.round((y / n) * 1000) / 1000;
  return h.hex();
}

async function rapier3d(s: Scene3): Promise<Engine & { info: Record<string, unknown> }> {
  if (threads !== 1) { process.stderr.write('phys3d: rapier3d has no threaded step in its JS build\n'); process.exit(2); }
  const pkg = '@dimforge/rapier3d-deterministic-compat';
  const R: any = (await import(pkg)).default;
  await R.init();
  const w = new R.World({ x: s.gravity[0], y: s.gravity[1], z: s.gravity[2] });
  w.timestep = DT;
  const bodies: any[] = [];
  for (const b of s.bodies) {
    const d = b.kind === 2 ? R.RigidBodyDesc.dynamic() : b.kind === 1 ? R.RigidBodyDesc.kinematicVelocityBased() : R.RigidBodyDesc.fixed();
    d.setTranslation(b.at[0], b.at[1], b.at[2]);
    if (!s.sleep) d.setCanSleep(false);
    const body = w.createRigidBody(d);
    const c = b.shape === 1 ? R.ColliderDesc.ball(b.half[0]) : R.ColliderDesc.cuboid(b.half[0], b.half[1], b.half[2]);
    w.createCollider(c.setDensity(b.density).setFriction(b.friction).setRestitution(0), body);
    bodies.push(body);
  }
  const pacer = new Pacer(s);
  const out = new Float32Array(7 * bodies.length);
  return {
    step() { pacer.next((i, vx) => bodies[i].setLinvel({ x: vx, y: 0, z: 0 }, true)); w.step(); },
    bodies: () => bodies.length,
    hash() {
      bodies.forEach((b, i) => { const p = b.translation(), q = b.rotation(); out.set([p.x, p.y, p.z, q.x, q.y, q.z, q.w], 7 * i); });
      return hashOf(out);
    },
    info: { version: R.version(), package: pkg, numSolverIterations: w.numSolverIterations, awake: () => bodies.filter((b) => !b.isSleeping()).length },
  };
}

async function wasm(name: 'box3d' | 'jolt', s: Scene3): Promise<Engine & { info: Record<string, unknown> }> {
  const url = pathToFileURL(join(HERE, 'phys3d/wasm', `${name}.mjs`)).href;
  const M: any = await (await import(url)).default();
  const substeps = name === 'box3d' ? 4 : 1;
  M._kb_create(threads, s.gravity[0], s.gravity[1], s.gravity[2], s.sleep ? 1 : 0);
  for (const b of s.bodies) M._kb_add(b.kind, b.shape, b.half[0], b.half[1], b.half[2], b.at[0], b.at[1], b.at[2], b.density, b.friction);
  const pacer = new Pacer(s);
  const n = M._kb_count();
  return {
    step() { pacer.next((i, vx) => M._kb_set_vel(i, vx, 0, 0)); M._kb_step(DT, substeps); },
    bodies: () => n,
    hash() {
      const p = M._malloc(28 * n);
      M._kb_read(p);
      const xs = new Float32Array(M.HEAPF32.buffer, p, 7 * n).slice();
      M._free(p);
      return hashOf(xs);
    },
    dispose() { M._kb_destroy(); },
    info: { substeps, threads, build: M.UTF8ToString(M._kb_build()), awake: () => M._kb_awake() },
  };
}

const eng = engine === 'rapier3d' ? await rapier3d(scene) : engine === 'box3d' || engine === 'jolt' ? await wasm(engine, scene) : null;
if (!eng) { process.stderr.write(`phys3d: no engine ${engine}\n`); process.exit(2); }
const a: Args = { scene: sceneId, base: -1, envs: 1, steps: scene.steps, warm: 1, json: true, rest: [] };
const { awake, ...info } = eng.info as { awake: () => number };
let awakeAtEnd = -1;
const hash = eng.hash.bind(eng);
eng.hash = () => { awakeAtEnd = awake(); return hash(); };
run(engine, a, eng, { threads, ...info, get awake() { return awakeAtEnd; }, get meanY() { return meanY; } });
// Emscripten's pthread pool keeps the event loop alive.
process.exit(0);
