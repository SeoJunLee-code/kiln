// Box2D v3 as Kiln's 2D rigid-body backend: bodies on the x/y plane, turning about z.
// Kiln's own WebAssembly build of Box2D (backends/box2d/kbox2d.wasm, made by kb/build.sh from one pinned
// commit plus kb/box2d.patch, committed): the same steps give the same bits on every machine and with any
// number of threads, which is what lets a physics scene keep a state hash.
//
// Unlike the Rapier backend this one is planar (`planar`): src/flat.ts leaves its worlds alone, and
// after each step the state of every dynamic body is in one float32 block (`block`, updated from the step's
// move events in one call), which src/rigid.ts reads into the components without asking body by body.
//
// Threads: KILN_PHYS_THREADS=K (Node) starts K - 1 workers (backends/box2d/worker.ts) on the module's shared
// memory; a world with PAR_MIN dynamic bodies or more then solves each step on all K (a smaller one costs more
// to hand out than it saves). The hash does not change. KILN_BOX2D_BUILD=compat loads the build without SIMD
// or threads (kbox2d-compat.wasm, also what a page that is not cross-origin isolated loads). A built game ships
// both (src/build.ts): a cross-origin isolated page (kiln serve, kiln desktop, a host that sends COOP and COEP)
// runs the threaded one on up to 4 cores, any other page the compat one; the state is the same bit for bit.
import type { Backend, BackendWorld, BodyDesc, JointDesc, Lets } from '../../src/physics.ts';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
const isNode = typeof (globalThis as { process?: { versions?: { node?: string } } }).process?.versions?.node === 'string';
const isolated = (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated;
// The build's limit is 2 GiB (32768 pages); it starts with 16 MiB and grows as Box2D allocates. A page that cannot
// reserve that much shared memory (a 32-bit browser) takes the compat build.
const sharedMemory = (): WebAssembly.Memory | null => {
  try { return new WebAssembly.Memory({ initial: 256, maximum: 32768, shared: true } as WebAssembly.MemoryDescriptor); } catch { return null; }
};
const asked = env?.KILN_BOX2D_BUILD ?? (isNode || isolated ? 'deluxe' : 'compat');
const shared = asked === 'compat' ? null : sharedMemory();
const compat = !shared;
const memory = shared ?? new WebAssembly.Memory({ initial: 256, maximum: 32768 });
// KILN_BOX2D_DIR: another build's folder (kb/build.sh with KB_OUT), for comparing two builds.
const wasmUrl = new URL(compat ? 'kbox2d-compat.wasm' : 'kbox2d.wasm', env?.KILN_BOX2D_DIR ? `file://${env.KILN_BOX2D_DIR.replace(/\/?$/, '/')}` : import.meta.url);
const bytes: BufferSource = isNode
  ? (await import('node:fs')).readFileSync(wasmUrl)
  : await (await fetch(wasmUrl)).arrayBuffer();
const module = await WebAssembly.compile(bytes);
/** Which build runs: 'deluxe' (SIMD, threads) or 'compat'. */
export const BUILD = compat ? 'compat' : 'deluxe';
const now = (): number => performance.now();
const X = (await WebAssembly.instantiate(module, { env: { memory, now } })).exports as unknown as Kb;

interface Kb {
  kb_scratch(): number; kb_alloc(n: number): number; kb_pages(): number; kb_set_threads(n: number): void;
  kb_world_create(gx: number, gy: number, threaded: number): number; kb_world_threads(w: number): void;
  kb_world_destroy(w: number): void; kb_world_step(w: number, dt: number, sub: number): void;
  kb_world_snapshot(w: number, ptr: number, cap: number): number; kb_world_restore(w: number, ptr: number, size: number): number;
  kb_world_cast_box(w: number, hx: number, hy: number, ox: number, oy: number, tx: number, ty: number, dx: number, dy: number, walker: number): number;
  kb_body_create(w: number, type: number, x: number, y: number, c: number, s: number, vx: number, vy: number, spin: number, damp: number, spinDamp: number, bullet: number, walker: number, user: number): void;
  kb_filter(categoryLow: number, categoryHigh: number, maskLow: number, maskHigh: number): void; kb_body_filter(i: number, wg: number): void;
  kb_body_destroy(i: number, wg: number): void;
  kb_shape_box(i: number, wg: number, hx: number, hy: number, density: number, friction: number, bounce: number): void;
  kb_shape_circle(i: number, wg: number, r: number, density: number, friction: number, bounce: number): void;
  kb_shape_capsule(i: number, wg: number, x1: number, y1: number, x2: number, y2: number, r: number, density: number, friction: number, bounce: number): void;
  kb_shape_hull(i: number, wg: number, count: number, density: number, friction: number, bounce: number): number;
  kb_body_set_transform(i: number, wg: number, x: number, y: number, c: number, s: number): void;
  kb_body_set_target(i: number, wg: number, x: number, y: number, c: number, s: number, dt: number, wake: number): void;
  kb_body_set_velocity(i: number, wg: number, vx: number, vy: number): void;
  kb_body_set_spin(i: number, wg: number, spin: number): void;
  kb_body_set_awake(i: number, wg: number, awake: number): void;
  kb_body_is_awake(i: number, wg: number): number;
  kb_body_type(i: number, wg: number): number;
  kb_body_mass(i: number, wg: number): number;
  kb_body_state(i: number, wg: number): void;
  kb_body_impulse(i: number, wg: number, ix: number, iy: number, px: number, py: number, wake: number): void;
  kb_body_impulse_center(i: number, wg: number, ix: number, iy: number, wake: number): void;
  kb_body_contacts(i: number, wg: number): number;
  kb_joint_create(w: number, kind: number, ai: number, awg: number, bi: number, bwg: number): void;
  kb_joint_destroy(i: number, wg: number): void;
  kb_joint_drive(i: number, wg: number, slider: number, lo: number, hi: number, speed: number, power: number): void;
  kb_block_create(cap: number): number; kb_block_destroy(b: number): void; kb_block_data(b: number): number; kb_block_count(b: number): number;
  kb_block_add(b: number, i: number, wg: number): number; kb_block_remove(b: number, slot: number): void;
  kb_block_update(b: number): void; kb_block_update_slot(b: number, slot: number): void; kb_block_update_moved(b: number, w: number): number;
  kb_world_profile(w: number): void; kb_set_profile(on: number): void;
}

/**
 * Threads: KILN_PHYS_THREADS in Node (1 unless set); on a cross-origin isolated page, the machine's cores up to 4.
 * A world steps on the stepping thread alone until the workers are up, and the hash does not depend on how many run.
 */
const nav = (globalThis as { navigator?: { hardwareConcurrency?: number } }).navigator;
export const THREADS = compat ? 1 : Math.max(1, (isNode ? Number(env?.KILN_PHYS_THREADS ?? 1) : Math.min(4, nav?.hardwareConcurrency ?? 1)) | 0);
/** Dynamic bodies from which a world is solved on the threads (KILN_BOX2D_PAR_MIN, for tests). */
const PAR_MIN = Math.max(1, Number(env?.KILN_BOX2D_PAR_MIN ?? 1000) | 0);
if (THREADS > 1) X.kb_set_threads(THREADS);
let spawned = false;
/** On a page: workers that are up and taking tasks (a world steps on the stepping thread alone until then). */
export let READY = 0;
/**
 * Start the THREADS - 1 workers, once, when the first world is big enough to be solved on them. Returns how many
 * started. A page whose policy forbids workers (CSP worker-src) makes the constructor throw where it is called: the
 * workers that did start keep the world going, and with none the world steps on this thread alone (same hash).
 */
let started = 0;
function spawn(): number {
  if (spawned) return started;
  spawned = true;
  const STACK = 1 << 20;
  for (let i = 1; i < THREADS; i++) {
    try {
      const stack = X.kb_alloc(STACK) + STACK;
      const data = { module, memory, stack };
      if (nodeWorker) new nodeWorker(new URL('./worker.ts', import.meta.url), { workerData: data }).unref();
      else {
        const ext = import.meta.url.slice(import.meta.url.lastIndexOf('.'));
        const wk = new Worker(new URL(`./worker${ext}`, import.meta.url), { type: 'module' });
        wk.onmessage = () => { READY++; };
        wk.postMessage(data);
      }
      started++;
    } catch (e) {
      console.warn(`kiln: box2d could not start a worker (${(e as Error).message ?? e}); stepping on ${started + 1} thread${started ? 's' : ''}`);
      break;
    }
  }
  return started;
}
const nodeWorker = THREADS > 1 && isNode ? (await import('node:worker_threads')).Worker : null;

const DYNAMIC = 2, KINEMATIC = 1, STATIC = 0;
/** What the next filter given or cast made is (kb/glue.c); without `as`, Box2D's own default, which meets everything. */
const filterBy = (as?: Lets): void => {
  if (as) X.kb_filter(as.group < 32 ? 1 << as.group : 0, as.group < 32 ? 0 : 1 << (as.group - 32), as.low, as.high);
  else X.kb_filter(1, 0, -1, -1);
};
// KILN_BOX2D_PROFILE=1: Box2D's own timings of every step, summed over all worlds, printed (ms per step) at exit.
const PROFILE = env?.KILN_BOX2D_PROFILE ? new Float64Array(23) : null;
let profiled = 0;
X.kb_set_profile(PROFILE ? 1 : 0);
if (PROFILE) {
  const names = ['step', 'pairs', 'collide', 'solve', 'solverSetup', 'constraints', 'prepareConstraints', 'integrateVelocities', 'warmStart', 'solveImpulses', 'integratePositions', 'relaxImpulses', 'restitution', 'storeImpulses', 'splitIslands', 'transforms', 'sensorHits', 'jointEvents', 'hitEvents', 'refit', 'bullets', 'sleepIslands', 'sensors'];
  (globalThis as unknown as { process: { on(e: string, f: () => void): void; stderr: { write(s: string): void } } }).process.on('exit', () => {
    const rows = names.map((n, i) => [n, PROFILE[i] / Math.max(1, profiled)] as const).filter(([, v]) => v >= 0.01);
    (globalThis as unknown as { process: { stderr: { write(s: string): void } } }).process.stderr.write(`box2d profile (ms/step over ${profiled} steps): ${rows.map(([n, v]) => `${n} ${v.toFixed(3)}`).join('  ')}\n`);
    const dbg = (X as unknown as { kb_dbg?: () => number }).kb_dbg;
    if (dbg) { views(); const d = f64.subarray(dbg() >> 3, (dbg() >> 3) + 64); (globalThis as unknown as { process: { stderr: { write(s: string): void } } }).process.stderr.write(`dbg ${[...d].map((v) => (v / Math.max(1, profiled)).toFixed(2)).join(' ')}\n`); }
  });
}
/** Substeps a step: Box2D's own default (its benchmarks and samples use 4). */
const SUBSTEPS = 4;
/** Values a body in the state block: x, y, cos, sin, vx, vy, spin, awake. */
export const STRIDE = 8;
const S = X.kb_scratch() >> 3;
let pages = -1, f64 = new Float64Array(0), f32 = new Float32Array(0);
/** The float64 and float32 views of the memory, made again when it grew. */
const views = (): void => {
  const n = X.kb_pages();
  if (n !== pages) { pages = n; f64 = new Float64Array(memory.buffer); f32 = new Float32Array(memory.buffer); }
};
const scratch = (): Float64Array => { views(); return f64; };

function fnv(bytes: Uint8Array, h = 0x811c9dc5): number {
  for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
/** The turn (cos, sin) of a quaternion about z. */
function cosSin(q: number[], to: number[]): number[] {
  const z = q[2], w = q[3], n = z * z + w * w;
  if (!(n > 0)) { to[0] = 1; to[1] = 0; return to; }
  to[0] = (w * w - z * z) / n; to[1] = (2 * z * w) / n;
  return to;
}
/** The quaternion z and w of a turn (cos, sin), w never below 0: with sqrt and division only, so the same bits everywhere. */
export function halfTurn(c: number, s: number, to: Float64Array | number[], at: number): void {
  if (c >= 0) { const w = Math.sqrt((1 + c) / 2); to[at] = s / (2 * w); to[at + 1] = w; }
  else { let z = Math.sqrt((1 - c) / 2); if (s < 0) z = -z; to[at] = z; to[at + 1] = s / (2 * z); }
}

/** The same as `hull2` of the four corners of a shape that bends the same way at each (going round, or the last two the other way about): most
 * bodies of a tile map, of which a large one makes thousands in its first tick. Nothing for any other four points. */
function four(p: number[]): number[] | undefined {
  for (const k of [2, 3]) {
    const [ax, ay, bx, by] = p, cx = p[2 * k], cy = p[2 * k + 1], dx = p[10 - 2 * k], dy = p[11 - 2 * k];
    const a = (bx - ax) * (cy - by) - (by - ay) * (cx - bx), b = (cx - bx) * (dy - cy) - (cy - by) * (dx - cx), c = (dx - cx) * (ay - dy) - (dy - cy) * (ax - dx), d = (ax - dx) * (by - ay) - (ay - dy) * (bx - ax);
    if (!(a > 0 && b > 0 && c > 0 && d > 0) && !(a < 0 && b < 0 && c < 0 && d < 0)) continue;
    const q = a > 0 ? [ax, ay, bx, by, cx, cy, dx, dy] : [ax, ay, dx, dy, cx, cy, bx, by];
    // From the leftmost on, of two the one with the lesser y.
    let m = 0;
    for (let i = 2; i < 8; i += 2) if (q[i] < q[m] || (q[i] === q[m] && q[i + 1] < q[m + 1])) m = i;
    return m ? q.slice(m).concat(q.slice(0, m)) : q;
  }
  return undefined;
}
/** A convex hull of points (x, y), counter-clockwise, at most 8 corners (Box2D's limit): the corners that add least are left out. */
function hull2(pts: number[]): number[] {
  const quick = pts.length === 8 ? four(pts) : undefined;
  if (quick) return quick;
  const p: [number, number][] = [];
  for (let i = 0; i < pts.length; i += 2) p.push([pts[i], pts[i + 1]]);
  p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], hi: [number, number][] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  const h = lo.slice(0, -1).concat(hi.slice(0, -1));
  while (h.length > 8) {
    let best = 0, area = Infinity;
    for (let i = 0; i < h.length; i++) {
      const a = Math.abs(cross(h[(i + h.length - 1) % h.length], h[i], h[(i + 1) % h.length]));
      if (a < area) { area = a; best = i; }
    }
    h.splice(best, 1);
  }
  return h.flat();
}

/** A body, shape or joint id as Box2D holds it, and the packed form the module's functions take (world0 | generation << 16). */
interface Id { index1: number; world0: number; generation: number; wg: number }
const idOf = (index1: number, world0: number, generation: number): Id => ({ index1, world0, generation, wg: (world0 | (generation << 16)) >>> 0 });
const madeId = (): Id => { const h = scratch(); return idOf(h[S], h[S + 1], h[S + 2]); };

/** One shape for the body: the 2D outline of its 3D shape, with the density that keeps its 3D mass. */
function shapesOf(id: Id, b: BodyDesc): void {
  const [hx, hy, hz] = b.half;
  const poly = (corners: number[], density: number): void => {
    const h = hull2(corners);
    if (h.length < 6) return;
    const s = scratch();
    for (let i = 0; i < h.length; i++) s[S + i] = h[i];
    X.kb_shape_hull(id.index1, id.wg, h.length / 2, density, b.friction, b.bounce);
  };
  // Lengths are the body's own; a box or a hull weighs what its depth (2 hz) makes it weigh.
  if (b.mesh || b.hull) {
    const sets = b.mesh ? [b.mesh.pts] : b.hull!;
    for (const at of sets) {
      const xy: number[] = [];
      for (let i = 0; i + 2 < at.length; i += 3) xy.push(at[i], at[i + 1]);
      poly(xy, b.density * 2 * hz);
    }
  } else if (b.shape === 'ball' || (b.shape === 'capsule' && 2 * (hy - hx) <= SLOP)) {
    // (A capsule no taller than wide is a ball: Box2D makes no shape at all of one that short, and a body without a shape
    // has no weight and meets nothing. Box3D does the same itself.)
    X.kb_shape_circle(id.index1, id.wg, hx, (b.density * 4 * hx) / 3, b.friction, b.bounce);
  } else if (b.shape === 'capsule') {
    // Standing along y; its height includes its round ends. Same mass as the 3D capsule.
    const r = hx, l = hy - hx;
    const v3 = Math.PI * r * r * 2 * l + (4 / 3) * Math.PI * r ** 3, a2 = 4 * r * l + Math.PI * r * r;
    X.kb_shape_capsule(id.index1, id.wg, 0, -l, 0, l, r, (b.density * v3) / a2, b.friction, b.bounce);
  } else if (b.shape === 'cylinder') {
    poly([-hx, -hy, hx, -hy, hx, hy, -hx, hy], (b.density * Math.PI * hx) / 2);
  } else if (b.shape === 'cone') {
    poly([-hx, -hy, hx, -hy, 0, hy], (b.density * Math.PI * hx) / 3);
  } else {
    X.kb_shape_box(id.index1, id.wg, hx, hy, b.density * 2 * hz, b.friction, b.bounce);
  }
}

/**
 * Box2D's B2_LINEAR_SLOP (0.005 m, one length unit a metre): its shape cast stops where the shapes are that far apart, and takes
 * whatever is nearer than 1.25 of it at the start for touched (b2CastShape: target and tolerance).
 */
const SLOP = 0.005, NEAR = SLOP * 1.25;
const BRACED = [0, 0, 0];
const NONE: { key: number; j: number[] }[] = [{ key: 0, j: [0, 0, 0] }];
NONE.length = 0;
/** The key of the body that stands for the world in joints; below every entity and tile key. */
const GROUND = Number.MIN_SAFE_INTEGER;
const CS = [1, 0];
const JOINT_KIND: Record<string, number> = { fixed: 0, slider: 1, rope: 3, spring: 3 };

interface Held { id: Id; a: number; b: number; kind: string }
interface State {
  world: number; dt: number; substeps: number; gravity: number[];
  /** Solved on the threads (PAR_MIN). */
  threaded?: boolean;
  /** Body ids by key, in the order they were added; each body's kind and its z (Box2D has none). */
  bodies: Map<number, Id>; kinds: Map<number, BodyDesc['kind']>; zs: Map<number, number>;
  /** Dynamic bodies' slots in the state block. */
  slots: Map<number, number>; block: number;
  joints: Map<number, Held>;
  /** Where each kinematic body was last sent, as Box2D holds it (x, y, cos, sin), and which of them have a speed since, to be taken from them
   * when they stop (`hold`). Box2D keeps the speed, so a world put back without these would let one that stops drift on. */
  sent?: Map<number, Float32Array>; moving?: Set<number>;
}

const makeWorld = (gravity: number[], threaded = false): number => X.kb_world_create(gravity[0], gravity[1], threaded && spawn() > 0 ? 1 : 0);

/** The world's snapshot, copied out of the module's memory. */
function snapshotOf(world: number): Uint8Array {
  const n = X.kb_world_snapshot(world, 0, 0), p = X.kb_alloc(n);
  X.kb_world_snapshot(world, p, n);
  views();
  const out = new Uint8Array(memory.buffer, p, n).slice();
  X.kb_free(p);
  return out;
}
function restoreInto(world: number, image: Uint8Array): boolean {
  const p = X.kb_alloc(image.length);
  views();
  new Uint8Array(memory.buffer, p, image.length).set(image);
  const ok = X.kb_world_restore(world, p, image.length) === 1;
  X.kb_free(p);
  return ok;
}

const copied = (m?: Map<number, Float32Array>): Map<number, Float32Array> => new Map([...(m ?? [])].map(([k, v]) => [k, v.slice()]));

function wrap(s: State): BackendWorld {
  const { bodies, kinds, zs, slots, joints } = s;
  const world = s.world, block = s.block;
  let threaded = !!s.threaded;
  const sent = copied(s.sent), moving = new Set(s.moving);
  // Dynamic bodies put somewhere or given a speed since the last step: their slots are read again after it.
  const placed = new Set<number>();
  let view = new Float32Array(0), viewPtr = -1, viewPages = -1, viewCount = -1;
  const blockOf = (): Float32Array => {
    const ptr = X.kb_block_data(block), n = X.kb_block_count(block);
    views();
    if (ptr !== viewPtr || pages !== viewPages || n !== viewCount) {
      view = f32.subarray(ptr >> 2, (ptr >> 2) + n * STRIDE);
      viewPtr = ptr; viewPages = pages; viewCount = n;
    }
    return view;
  };
  const touched: { key: number; j: number[] }[] = [], pool: { key: number; j: number[] }[] = [];
  // A body's key by Box2D's index of it (user data is not relied on: kept by a snapshot or not, the index is).
  const keyOf = new Map<number, number>();
  for (const [k, b] of bodies) keyOf.set(b.index1, k);
  const id = (key: number): Id => bodies.get(key)!;
  return {
    planar: true,
    addBody(key: number, b: BodyDesc): void {
      const type = b.kind === 'dynamic' ? DYNAMIC : b.kind === 'kinematic' ? KINEMATIC : STATIC;
      cosSin(b.rot, CS);
      X.kb_body_create(world, type, b.at[0], b.at[1], CS[0], CS[1], b.vel[0], b.vel[1], b.spin[2], b.damp || 0, b.spinDamp || 0, b.ccd ? 1 : 0, b.walker ? 1 : 0, key >>> 0);
      const made = madeId();
      shapesOf(made, b);
      bodies.set(key, made); kinds.set(key, b.kind); zs.set(key, b.at[2]); keyOf.set(made.index1, key);
      if (b.kind === 'dynamic') slots.set(key, X.kb_block_add(block, made.index1, made.wg));
    },
    removeBody(key: number): void {
      const b = bodies.get(key);
      if (!b) return;
      for (const [k, j] of joints) if (j.a === key || j.b === key) joints.delete(k);
      const slot = slots.get(key);
      if (slot !== undefined) { X.kb_block_remove(block, slot); slots.delete(key); }
      X.kb_body_destroy(b.index1, b.wg);
      keyOf.delete(b.index1);
      bodies.delete(key); kinds.delete(key); zs.delete(key);
      sent.delete(key); moving.delete(key); placed.delete(key);
    },
    addJoint(key: number, j: JointDesc): void {
      if (j.b === null && !bodies.has(GROUND)) {
        X.kb_body_create(world, STATIC, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, GROUND >>> 0);
        const g = madeId();
        bodies.set(GROUND, g); keyOf.set(g.index1, GROUND);
      }
      // The other body is Box2D's first, so that angles, distances and motors read as this one's (as with Rapier).
      const a = id(j.b ?? GROUND), b = id(j.a), h = scratch();
      h[S] = j.anchorB[0]; h[S + 1] = j.anchorB[1]; cosSin(j.frameB, CS); h[S + 2] = CS[0]; h[S + 3] = CS[1];
      h[S + 4] = j.anchorA[0]; h[S + 5] = j.anchorA[1]; cosSin(j.frameA, CS); h[S + 6] = CS[0]; h[S + 7] = CS[1];
      if (j.kind === 'rope' || j.kind === 'spring') {
        // (Box2D makes no joint of length 0: one that holds a body where it is.)
        h[S + 8] = j.length || 0.005;
        if (j.kind === 'rope') h[S + 9] = 1;
        else {
          // Kiln's stiffness and damping (per unit of length and of speed) as the frequency and damping ratio of a mass of 1 (kb/box2d.patch
          // makes them those of what the spring moves).
          h[S + 9] = 2;
          h[S + 10] = Math.sqrt(Math.max(0, j.stiff)) / (2 * Math.PI);
          h[S + 11] = j.stiff > 0 ? j.damp / (2 * Math.sqrt(j.stiff)) : 0;
        }
      }
      X.kb_joint_create(world, JOINT_KIND[j.kind] ?? 2, a.index1, a.wg, b.index1, b.wg);
      joints.set(key, { id: madeId(), a: j.a, b: j.b ?? GROUND, kind: j.kind });
    },
    removeJoint(key: number): void {
      const j = joints.get(key);
      if (!j) return;
      X.kb_joint_destroy(j.id.index1, j.id.wg);
      joints.delete(key);
    },
    driveJoint(key: number, min: number, max: number, motor: number, power: number): void {
      const held = joints.get(key)!;
      // A hinge or ball takes limits and a motor, a slider too; every joint is woken with its bodies.
      const kind = held.kind === 'hinge' || held.kind === 'ball' ? 0 : held.kind === 'slider' ? 1 : 2;
      X.kb_joint_drive(held.id.index1, held.id.wg, kind, min, max, motor, power);
    },
    hold(key: number): void {
      if (!moving.delete(key)) return;
      const b = id(key);
      X.kb_body_set_velocity(b.index1, b.wg, 0, 0);
      X.kb_body_set_spin(b.index1, b.wg, 0);
    },
    moveKinematic(key: number, at: number[], put?: boolean, rot?: number[]): void {
      const b = id(key);
      if (rot) cosSin(rot, CS); else { CS[0] = 1; CS[1] = 0; }
      let had = sent.get(key);
      const same = !put && had && had[0] === Math.fround(at[0]) && had[1] === Math.fround(at[1]) && had[2] === Math.fround(CS[0]) && had[3] === Math.fround(CS[1]);
      if (same) { this.hold(key); return; }
      if (!had) sent.set(key, had = new Float32Array(4));
      had[0] = at[0]; had[1] = at[1]; had[2] = CS[0]; had[3] = CS[1];
      zs.set(key, at[2]);
      if (put) {
        X.kb_body_set_transform(b.index1, b.wg, at[0], at[1], CS[0], CS[1]);
        if (moving.delete(key)) { X.kb_body_set_velocity(b.index1, b.wg, 0, 0); X.kb_body_set_spin(b.index1, b.wg, 0); }
        return;
      }
      X.kb_body_set_target(b.index1, b.wg, at[0], at[1], CS[0], CS[1], s.dt, 1);
      moving.add(key);
    },
    groups: 64,
    filter(key: number, as: Lets): void {
      const b = bodies.get(key);
      if (!b) return;
      filterBy(as);
      X.kb_body_filter(b.index1, b.wg);
      filterBy();
    },
    cast(half: number[], at: number[], dir: number[], max: number, as?: Lets, lift = false): { dist: number; key: number } | null {
      if (as) filterBy(as);
      // For a mover with `body` the box is cast `NEAR` smaller all round, so that what Box2D takes for touched is what touches the box, as
      // the box3d backend's `cast`, where it says why. The face ahead then stops `NEAR - SLOP` too late, which the way is made longer by and
      // the answer less; and it goes two slops on, as it finds what is round that much later than what is flat. A lift is told what it always
      // was, 5 mm too little of a crate and too much of a ball: it lives by it (docs/BOX2D-MOVERS-2026-12-22.ko.md), till #382.
      const x = lift ? 0 : Math.min(NEAR, half[0] / 2), y = lift ? 0 : Math.min(NEAR, half[1] / 2), late = lift ? 0 : Math.max(0, (dir[0] ? x : y) - SLOP), way = lift ? max : max + late + 2 * SLOP;
      // The dynamic bodies' hits, each shortening the sweep (a body it overlaps only if it moves further in:
      // kb/glue.c kbCastHit); the nearest counts, the lowest key among equals.
      const n = X.kb_world_cast_box(world, half[0] - x, half[1] - y, at[0], at[1], dir[0] * way, dir[1] * way, dir[0], dir[1], +!lift), h = scratch();
      if (as) filterBy();
      let found: { dist: number; key: number } | null = null;
      for (let i = 0; i < n; i++) {
        const r = S + 6 * i;
        const dist = Math.max(0, h[r + 3] * way - late), key = keyOf.get(h[r])!;
        if (dist > max) continue;
        if (!found || dist < found.dist || (dist === found.dist && key < found.key)) found = { dist, key };
      }
      return found;
    },
    push(key: number, impulse: number[], at?: number[]): void {
      const b = id(key);
      if (at) X.kb_body_impulse(b.index1, b.wg, impulse[0], impulse[1], at[0], at[1], 1);
      else X.kb_body_impulse_center(b.index1, b.wg, impulse[0], impulse[1], 1);
      // The block says what the body is now: a push after the step, by a mover it ran into, is read straight after (as box3d).
      const slot = slots.get(key);
      if (slot !== undefined) X.kb_block_update_slot(block, slot);
    },
    place(key: number, at: number[] | null, rot: number[] | null, vel: number[] | null, spin: number[] | null): void {
      const b = id(key);
      if (at || rot) {
        X.kb_body_state(b.index1, b.wg);
        const h = scratch();
        let x = h[S], y = h[S + 1];
        if (at) { x = at[0]; y = at[1]; zs.set(key, at[2]); }
        if (rot) cosSin(rot, CS); else { CS[0] = h[S + 2]; CS[1] = h[S + 3]; }
        X.kb_body_set_transform(b.index1, b.wg, x, y, CS[0], CS[1]);
      }
      if (vel) X.kb_body_set_velocity(b.index1, b.wg, vel[0], vel[1]);
      if (spin) X.kb_body_set_spin(b.index1, b.wg, spin[2]);
      X.kb_body_set_awake(b.index1, b.wg, 1);
      placed.add(key);
    },
    mass(key: number): number { const b = id(key); return X.kb_body_mass(b.index1, b.wg); },
    step(): void {
      if (THREADS > 1 && !threaded && slots.size >= PAR_MIN) { threaded = true; if (spawn() > 0) X.kb_world_threads(world); }
      X.kb_world_step(world, s.dt, s.substeps);
      if (PROFILE) { X.kb_world_profile(world); const h = scratch(); for (let i = 0; i < 23; i++) PROFILE[i] += h[S + i]; profiled++; }
      X.kb_block_update_moved(block, world);
      if (placed.size) { for (const k of placed) { const slot = slots.get(k); if (slot !== undefined) X.kb_block_update_slot(block, slot); } placed.clear(); }
    },
    near: NEAR,
    braced(key: number): number[] {
      const b = id(key), n = X.kb_body_contacts(b.index1, b.wg), h = scratch(), sum = BRACED;
      sum[0] = sum[1] = 0;
      for (let i = 0; i < n; i++) {
        const o = S + 8 * i, first = keyOf.get(h[o]) === key;
        if (h[o + (first ? 3 : 2)] !== 0) continue;
        const k = first ? -h[o + 7] : h[o + 7];
        sum[0] += k * h[o + 4]; sum[1] += k * h[o + 5];
      }
      return sum;
    },
    touching(key: number, lift = false): { key: number; j: number[] }[] {
      const b = id(key), n = X.kb_body_contacts(b.index1, b.wg);
      if (!n) return NONE;
      const h = scratch();
      let count = 0;
      for (let i = 0; i < n; i++) {
        const r = S + 8 * i, aMine = keyOf.get(h[r]) === key;
        // The other body: skipped unless dynamic.
        if (h[aMine ? r + 3 : r + 2] !== DYNAMIC) continue;
        const other = keyOf.get(h[aMine ? r + 1 : r])!, k = lift ? h[r + 6] : h[r + 7];
        // The normal points from A to B, so what B gives A goes against it, and what A gives B along it. A lift is told
        // what it always was, the last sub-step's and the wrong way about (as with `cast`), till #382.
        const sign = aMine === lift ? 1 : -1;
        if (!k) continue;
        const t = pool[count] ??= { key: 0, j: [0, 0, 0] };
        t.key = other; t.j[0] = h[r + 4] * k * sign; t.j[1] = h[r + 5] * k * sign; t.j[2] = 0;
        touched[count++] = t;
      }
      if (!count) return NONE;
      touched.length = count;
      for (let i = 1; i < count; i++) { const t = touched[i]; let k = i; for (; k > 0 && touched[k - 1].key > t.key; k--) touched[k] = touched[k - 1]; touched[k] = t; }
      return touched;
    },
    contacts(key: number, out: number[]): void {
      out[0] = out[1] = out[2] = 0;
      const b = id(key), n = X.kb_body_contacts(b.index1, b.wg), h = scratch();
      for (let i = 0; i < n; i++) {
        const r = S + 8 * i, sign = keyOf.get(h[r]) === key ? -1 : 1, k = h[r + 7];
        out[0] += h[r + 4] * k * sign; out[1] += h[r + 5] * k * sign;
      }
      out[3] = h[S + 8 * n];
    },
    read(key: number, out: Float64Array): void {
      const b = id(key);
      X.kb_body_state(b.index1, b.wg);
      const h = scratch();
      out[0] = h[S]; out[1] = h[S + 1]; out[2] = zs.get(key) ?? 0;
      out[3] = 0; out[4] = 0; halfTurn(h[S + 2], h[S + 3], out, 5);
      out[7] = h[S + 4]; out[8] = h[S + 5]; out[9] = 0;
      out[10] = 0; out[11] = 0; out[12] = h[S + 6];
    },
    asleep(key: number): boolean { const b = id(key); return !X.kb_body_is_awake(b.index1, b.wg); },
    hash(): number {
      // Every dynamic body's state as Box2D holds it (32-bit), in the order they were added.
      X.kb_block_update(block);
      const all = blockOf(), mine = new Float32Array(slots.size * STRIDE);
      let n = 0;
      for (const slot of slots.values()) { mine.set(all.subarray(slot * STRIDE, slot * STRIDE + STRIDE), n); n += STRIDE; }
      return fnv(new Uint8Array(mine.buffer));
    },
    save(): { bytes: number; state: unknown } {
      const snapshot = snapshotOf(world);
      const raw = (m: Map<number, Id>) => new Map([...m].map(([k, v]) => [k, { index1: v.index1, generation: v.generation }]));
      return {
        bytes: snapshot.length,
        state: { snapshot, dt: s.dt, substeps: s.substeps, gravity: s.gravity, bodies: raw(bodies), kinds: new Map(kinds), zs: new Map(zs), joints: new Map([...joints].map(([k, j]) => [k, { ...j, id: { index1: j.id.index1, generation: j.id.generation } }])), sent: copied(sent), moving: new Set(moving) },
      };
    },
    planarBlock: (): Float32Array => blockOf(),
    slot: (key: number): number => slots.get(key) ?? -1,
    free(): void { X.kb_block_destroy(block); X.kb_world_destroy(world); },
  } as BackendWorld & { planarBlock(): Float32Array; slot(key: number): number };
}

const backend: Backend = {
  name: 'box2d',
  most: 128,   // B2_MAX_WORLDS
  create(gravity: number[], dt: number, substeps = SUBSTEPS): BackendWorld {
    return wrap({ world: makeWorld(gravity), dt, substeps, gravity: gravity.slice(), bodies: new Map(), kinds: new Map(), zs: new Map(), slots: new Map(), block: X.kb_block_create(64), joints: new Map() });
  },
  restore(state: unknown): BackendWorld {
    const st = state as { snapshot: Uint8Array; dt: number; substeps: number; gravity: number[]; bodies: Map<number, { index1: number; generation: number }>; kinds: Map<number, BodyDesc['kind']>; zs: Map<number, number>; joints: Map<number, Held & { id: { index1: number; generation: number } }>; sent: Map<number, Float32Array>; moving: Set<number> };
    let dynamic = 0;
    for (const k of st.kinds.values()) if (k === 'dynamic') dynamic++;
    const threaded = THREADS > 1 && dynamic >= PAR_MIN, world = makeWorld(st.gravity, threaded);
    restoreInto(world, st.snapshot);
    const w0 = (world & 0xFFFF) - 1;
    const bodies = new Map<number, Id>(), slots = new Map<number, number>(), block = X.kb_block_create(Math.max(64, st.bodies.size));
    for (const [k, v] of st.bodies) {
      const bid = idOf(v.index1, w0, v.generation);
      bodies.set(k, bid);
      if (st.kinds.get(k) === 'dynamic') slots.set(k, X.kb_block_add(block, bid.index1, bid.wg));
    }
    const joints = new Map<number, Held>();
    for (const [k, j] of st.joints) joints.set(k, { ...j, id: idOf(j.id.index1, w0, j.id.generation) });
    return wrap({ world, dt: st.dt, substeps: st.substeps, gravity: st.gravity, threaded, bodies, kinds: new Map(st.kinds), zs: new Map(st.zs), slots, block, joints, sent: st.sent, moving: st.moving });
  },
};
export default backend;
