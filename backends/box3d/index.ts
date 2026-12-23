// Box3D as a Kiln 3D rigid-body backend (experiment, docs/EXP-TICK3D-2026-12-19.ko.md): Box3D (erincatto/box3d, MIT)
// built to WebAssembly with Kiln's glue by k3/build.sh (kbox3d.mjs + kbox3d.wasm, committed). Like the box2d backend it
// keeps every dynamic body's state in one block (`spaceFixed`, 16 values a body in Kiln's fixed-point, written in C
// from Box3D's own finalize stage), which src/rigid.ts reads into the components without asking body by body.
//
// Saving a world is Box3D's own snapshot (k3/glue.c `k3_world_save`): a restored world steps exactly as the saved one.
//
// Threads: KILN_PHYS_THREADS=K gives a world with PAR_MIN dynamic bodies or more K workers (Kiln's own pool in
// k3/glue.c, on Emscripten's pthreads). The hash does not change with K.
import type { Backend, BackendWorld, BodyDesc, JointDesc, Lets, TileGrid, TilePiece } from '../../src/physics.ts';
import { KilnFail } from '../../src/scene.ts';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
interface Heap { HEAPU8: Uint8Array; HEAP32: Int32Array; HEAPF32: Float32Array; HEAPF64: Float64Array }
interface K3 extends Heap {
  UTF8ToString(p: number): string;
  _k3_scratch(): number; _k3_build(): number;
  _k3_world_create(gx: number, gy: number, gz: number, workers: number): number; _k3_world_destroy(w: number): void; _k3_world_workers(w: number, n: number): void; _k3_threads?(n: number): void;
  _k3_world_step(w: number, dt: number, sub: number): void;
  _k3_block_update(w: number): void; _k3_block_update_slot(w: number, slot: number): void; _k3_block_data(w: number): number; _k3_block_fixed(w: number): number; _k3_block_count(w: number): number;
  _k3_filter(categoryLow: number, categoryHigh: number, maskLow: number, maskHigh: number): void; _k3_body_filter(h: number): void;
  _k3_body_create(w: number, type: number, x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number,
    vx: number, vy: number, vz: number, wx: number, wy: number, wz: number, damp: number, spinDamp: number, bullet: number, walker: number): number;
  _k3_body_slot(h: number): number; _k3_body_destroy(h: number): void;
  _k3_shape_box(h: number, hx: number, hy: number, hz: number, density: number, friction: number, bounce: number): void;
  _k3_shape_sphere(h: number, r: number, density: number, friction: number, bounce: number): void;
  _k3_shape_capsule(h: number, l: number, r: number, density: number, friction: number, bounce: number): void;
  _k3_shape_hull(h: number, count: number, density: number, friction: number, bounce: number): number;
  _k3_body_set_transform(h: number, x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number): void;
  _k3_body_set_target(h: number, x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number, dt: number): void;
  _k3_body_set_velocity(h: number, vx: number, vy: number, vz: number): void;
  _k3_body_set_spin(h: number, wx: number, wy: number, wz: number): void;
  _k3_body_set_awake(h: number, a: number): void; _k3_body_awake(h: number): number; _k3_body_mass(h: number): number;
  _k3_body_state(h: number): void;
  _k3_body_impulse(h: number, ix: number, iy: number, iz: number, px: number, py: number, pz: number, center: number): void;
  _k3_body_contacts(h: number): number;
  _k3_world_profile(w: number): void;
  _malloc(n: number): number; _free(p: number): void;
  _k3_shape_mesh(h: number, vertices: number, vertexCount: number, indices: number, triangleCount: number, friction: number, bounce: number): number;
  _k3_shape_tiles(h: number, cells: number, wide: number, a: number, b: number, n: number, deep: number, ground: number, size: number, depth: number, flat: number, friction: number, bounce: number): number;
  _k3_body_triangles(h: number): number;
  _k3_joint_create(w: number, kind: number, a: number, b: number, ground: number): number; _k3_joint_destroy(j: number): void;
  _k3_joint_drive(j: number, kind: number, lo: number, hi: number, speed: number, power: number): void;
  _k3_world_save(w: number): number; _k3_world_restore(image: number, size: number): number;
  _k3_world_cast_box(w: number, hx: number, hy: number, hz: number, ox: number, oy: number, oz: number, tx: number, ty: number, tz: number, dx: number, dy: number, dz: number): number;
}
const isNode = typeof (globalThis as { process?: { versions?: { node?: string } } }).process?.versions?.node === 'string';
const isolated = (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated;
// The build with threads runs on shared memory: in Node, and on a page that is cross-origin isolated. Any other page, and a
// browser that cannot reserve that much shared memory, runs the same build alone: one thread, a memory of its own.
// KILN_BOX3D_BUILD=alone does that in Node. A built game ships this build and no other (src/build.ts).
// KILN_BOX3D_BUILD=compat loads the build made without threads: the same bits.
const asked = env?.KILN_BOX3D_BUILD ?? (isNode || isolated ? 'deluxe' : 'alone');
const compat = asked === 'compat';
const NAME = compat ? 'kbox3d-compat' : 'kbox3d';
// KILN_BOX3D_DIR: another build's folder (k3/build.sh with K3_OUT), for comparing two builds.
const file = (ext: string): string => env?.KILN_BOX3D_DIR ? `file://${env.KILN_BOX3D_DIR.replace(/\/?$/, '/')}${NAME}.${ext}` : new URL(`./${NAME}.${ext}`, import.meta.url).href;
// As k3/build.sh links it: 256 MiB at the start, 2 GiB at most.
const LIMITS = { initial: 4096, maximum: 32768 };
const sharedMemory = (): WebAssembly.Memory | null => {
  try { return new WebAssembly.Memory({ ...LIMITS, shared: true } as WebAssembly.MemoryDescriptor); } catch { return null; }
};
/** A module whose memory import asks for shared memory, asking for a plain one instead (atomics on a plain memory are valid): null if it has no such import. */
export function unshared(wasm: Uint8Array): Uint8Array | null {
  const b = wasm.slice();
  let p = 8;
  const num = (): number => { let v = 0, by = 1, c: number; do { c = b[p++]; v += (c & 127) * by; by *= 128; } while (c & 128); return v; };
  while (p < b.length) {
    const id = b[p++], size = num(), end = p + size;
    if (id !== 2) { p = end; continue; }
    for (let n = num(); n > 0; n--) {
      for (let i = 0; i < 2; i++) { const len = num(); p += len; }
      const kind = b[p++];
      if (kind === 2) { if (b[p] !== 3) return null; b[p] = 1; return b; }
      if (kind !== 0) return null;
      num();
    }
    return null;
  }
  return null;
}
let memory = asked === 'deluxe' ? sharedMemory() : null;
/** Whether workers can share the module's memory. */
const together = !!memory;
const nav = (globalThis as { navigator?: { hardwareConcurrency?: number } }).navigator;
/**
 * The threads a big world may step on: KILN_PHYS_THREADS in Node (1 unless set); on a cross-origin isolated page one fewer than
 * the machine's cores, up to 4. Once started a worker looks for work at every step of a world on more than one thread, wanted or not, so one
 * more than there are cores slows all of those from then on; and Safari says 4 on a machine of 3.
 */
export const THREADS = together ? Math.max(1, (isNode ? Number(env?.KILN_PHYS_THREADS ?? 1) : Math.min(4, (nav?.hardwareConcurrency ?? 1) - 1)) | 0) : 1;
/** On a page: workers that are up and taking tasks. A world steps on this thread alone until then, to the same hash. */
export let READY = 0;
let refused = false;
/**
 * A page's worker for the pool. Where the page may not have one (its policy forbids workers, or the script does not come)
 * the pool gets one that never answers, a warning is printed once, and the stepping thread does the work itself.
 */
function PageWorker(url: URL, options: WorkerOptions): object {
  const no = (why: string): void => { if (!refused) console.warn(`kiln: box3d could not start a worker (${why}); stepping on ${READY + 1} thread${READY ? 's' : ''}`); refused = true; };
  if (refused) return { postMessage() {}, terminate() {} };
  try {
    const w = new Worker(url, options);
    w.addEventListener('message', (e) => { if ((e.data as { cmd?: string })?.cmd === 'loaded') READY++; });
    w.addEventListener('error', (e) => { e.preventDefault(); no(e.message || 'its script did not load'); });
    // Emscripten's own handler throws the error again, which would stop the page for a worker it can do without.
    Object.defineProperty(w, 'onerror', { set() {} });
    return w;
  } catch (e) { no((e as Error).message ?? String(e)); return { postMessage() {}, terminate() {} }; }
}
const factory = (await import(file('mjs'))).default as (opts: Record<string, unknown>) => Promise<K3>;
/** The module alone: its bytes asking for a plain memory; where the browser will not have atomics on one, a shared memory nobody shares. */
async function alone(): Promise<Record<string, unknown>> {
  const url = new URL(file('wasm'));
  const bytes = new Uint8Array(isNode ? (await import('node:fs')).readFileSync(url) : await (await fetch(url)).arrayBuffer());
  const plain = unshared(bytes);
  let module = plain && await WebAssembly.compile(plain as BufferSource).catch(() => null);
  if (module) memory = new WebAssembly.Memory(LIMITS);
  else { module = await WebAssembly.compile(bytes); memory = sharedMemory(); }
  return { k3Alone: true, instantiateWasm: (imports: WebAssembly.Imports, done: (i: WebAssembly.Instance, m: WebAssembly.Module) => void) => { void WebAssembly.instantiate(module, imports).then((i) => done(i, module)); } };
}
// In Node the pool's threads are started with the module (one less than the threads a step runs on: the caller is one). A
// page starts them with its first world that is big enough.
const M = await factory(compat ? {} : { ...(together ? { k3Threads: isNode ? THREADS - 1 : 0, ...(isNode ? {} : { k3Worker: PageWorker }) } : await alone()), wasmMemory: memory });
export const BUILD = M.UTF8ToString(M._k3_build());
// KILN_BOX3D_PROFILE=1: Box3D's own timings of every step, summed over all worlds, printed (ms per step) at exit.
const PROFILE = env?.KILN_BOX3D_PROFILE ? new Float64Array(23) : null;
let profiled = 0;
if (PROFILE) {
  const names = ['step', 'pairs', 'collide', 'solve', 'solverSetup', 'constraints', 'prepareConstraints', 'integrateVelocities', 'warmStart', 'solveImpulses', 'integratePositions', 'relaxImpulses', 'restitution', 'storeImpulses', 'splitIslands', 'transforms', 'sensorHits', 'jointEvents', 'hitEvents', 'refit', 'bullets', 'sleepIslands', 'sensors'];
  (globalThis as unknown as { process: { on(e: string, f: () => void): void } }).process.on('exit', () => {
    const rows = names.map((n, i) => [n, PROFILE[i] / Math.max(1, profiled)] as const).filter(([, v]) => v >= 0.01);
    (globalThis as unknown as { process: { stderr: { write(s: string): void } } }).process.stderr.write(`box3d profile (ms/step over ${profiled} steps): ${rows.map(([n, v]) => `${n} ${v.toFixed(3)}`).join('  ')}\n`);
  });
}
/** Dynamic bodies from which a world is solved on the threads (KILN_BOX3D_PAR_MIN, for tests): a smaller one costs more to hand out than it saves. */
const PAR_MIN = Math.max(1, Number(env?.KILN_BOX3D_PAR_MIN ?? 3000) | 0);
/**
 * How many threads a world steps on is tried out where nobody said it (a page, whose browser may say more cores than there are,
 * as Safari does; and a world too small for all of them, in Node too): four steps on as many as now, eight on one more or one
 * fewer, four as now, and the quicker stays, if it is quicker by a tenth. A try slower by a tenth ends after its fourth step,
 * one with a step twice as slow at once. The first try comes after LOOK steps, the next one later each time nothing changed.
 * Steps under BUSY ms (a running mean) are left as they are, and worlds of fewer than FEW bodies, which gained nothing from a
 * second thread. A world whose steps fall under half of BUSY, as a pile that came to rest, goes back to one thread, where such
 * steps are quickest, and is tried again from the start once they are over BUSY (between the two nothing changes back and forth).
 * A big world is not tried on one thread while it is busy: two were quicker on every machine measured, also with other programs on all
 * its cores, and one thread for a dozen steps in the middle of a collapse was the slowest tick of the run (docs/TICK3D-2026-12-19.ko.md).
 * (A worker too many is not ended: `terminate` stops it some time later, in the middle of a task the step then waits for.)
 * What a clock decides here is only how many threads run, which no hash sees. (KILN_BOX3D_TRY: 0 never tries, 1 tries big
 * worlds in Node too, 2 tries whatever it takes, for tests.)
 */
const TRY = Number(env?.KILN_BOX3D_TRY ?? (env?.KILN_BOX3D_PAR_MIN ? 0 : isNode ? 0.5 : 1)), BUSY = TRY === 2 ? 0 : 1, LOOK = 4, LATEST = 3600, FEW = TRY === 2 ? 0 : 500;
/** Threads a big world starts on: all of them in Node, where they were asked for; on a page two, until a world there found more or fewer quicker. */
let first = isNode ? THREADS : Math.min(2, THREADS);
interface Tries { other: number; at: number; now: number; then: number; wait: number; gap: number; fewer: boolean; whole: boolean; mean: number }
/**
 * Box3D's B3_LINEAR_SLOP (0.005 m, one length unit a metre): its shape cast stops where the shapes are that far apart, and takes
 * whatever is nearer than 1.25 of it at the start for touched (b3ShapeCast: target and tolerance).
 */
const SLOP = 0.005, NEAR = SLOP * 1.25;
/** Box3D's own default (its benchmarks and samples). */
const SUBSTEPS = 4;
export const STRIDE = 16;
const S = M._k3_scratch() >> 3;
let views: Heap = M;
/**
 * The memory as arrays, made again when it grew (another thread may have grown it). A plain memory's old arrays are empty from then
 * on, and on a page that runs alone from any allocation (k3/mem.c asks for its size by growing it by nothing): none is kept over a
 * call into the module, here or in src/rigid.ts (tests/fixtures/shaken.ts).
 */
const heap = (): Heap => {
  if (!memory) return M;
  const b = memory.buffer;
  if (views.HEAPU8.buffer !== b) views = { HEAPU8: new Uint8Array(b), HEAP32: new Int32Array(b), HEAPF32: new Float32Array(b), HEAPF64: new Float64Array(b) };
  return views;
};
const f64 = (): Float64Array => heap().HEAPF64;

const fail = (what: string): never => {
  throw new KilnFail([{ code: 'K130', file: 'scene', line: 0, msg: `physics=box3d cannot do ${what} yet (docs/EXP-TICK3D-2026-12-19.ko.md)`, hint: 'use physics=rapier' }]);
};
function fnv(bytes: Uint8Array, h = 0x811c9dc5): number {
  for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
const BRACED = [0, 0, 0];
const NONE: { key: number; j: number[] }[] = [];
const DYNAMIC = 2;
/** What the next filter given or cast made is (k3/glue.c); without `as`, Box3D's own default, which meets everything. */
const filterBy = (as?: Lets): void => {
  if (as) M._k3_filter(as.group < 32 ? 1 << as.group : 0, as.group < 32 ? 0 : 1 << (as.group - 32), as.low, as.high);
  else M._k3_filter(-1, -1, -1, -1);
};

/** A hull's points into the scratch buffer, and the shape made from them. */
function hullShape(h: number, pts: number[], b: BodyDesc): void {
  const s = f64(), n = Math.min(170, Math.floor(pts.length / 3));
  for (let i = 0; i < 3 * n; i++) s[S + i] = pts[i];
  M._k3_shape_hull(h, n, b.density, b.friction, b.bounce);
}
/** Points of a round shape standing along y, `sides` round: a cylinder (top radius r) or cone (top 0). */
function roundPts(r: number, hy: number, top: number, sides = 16): number[] {
  const pts: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (2 * Math.PI * i) / sides, c = Math.cos(a), s = Math.sin(a);
    pts.push(r * c, -hy, r * s);
    if (top > 0) pts.push(top * c, hy, top * s);
  }
  if (top === 0) pts.push(0, hy, 0);
  return pts;
}
/** A fixed body's triangles, copied into the module's memory for Box3D (which keeps them). */
function meshShape(h: number, b: BodyDesc): void {
  const { pts, tris } = b.mesh!, nv = Math.floor(pts.length / 3), nt = Math.floor(tris.length / 3);
  const pv = M._malloc(nv * 12), pi = M._malloc(nt * 12);
  heap().HEAPF32.set(pts.length === nv * 3 ? pts : pts.slice(0, nv * 3), pv >> 2);
  heap().HEAP32.set(tris.subarray(0, nt * 3), pi >> 2);
  const ok = M._k3_shape_mesh(h, pv, nv, pi, nt, b.friction, b.bounce);
  M._free(pi);
  if (!ok) fail('this triangle mesh');
}
function shapesOf(h: number, b: BodyDesc): void {
  const [hx, hy, hz] = b.half;
  if (b.mesh) { meshShape(h, b); return; }
  if (b.hull) { for (const pts of b.hull) hullShape(h, pts, b); return; }
  if (b.shape === 'ball') M._k3_shape_sphere(h, hx, b.density, b.friction, b.bounce);
  else if (b.shape === 'capsule') M._k3_shape_capsule(h, Math.max(0, hy - hx), hx, b.density, b.friction, b.bounce);
  else if (b.shape === 'cylinder') hullShape(h, roundPts(hx, hy, hx), b);
  else if (b.shape === 'cone') hullShape(h, roundPts(hx, hy, 0), b);
  else M._k3_shape_box(h, hx, hy, hz, b.density, b.friction, b.bounce);
}

/** From now on the world's steps run on n threads, which are started if they are not there yet. */
function hand(world: number, n: number): number {
  if (n > 1) M._k3_threads?.(n);
  M._k3_world_workers(world, n);
  return n;
}

/** The number to try next from n: one more, or one fewer where there is no more or that is whose turn it is. A big world is never tried on one (0: no try). */
function tried(n: number, fewer: boolean, big: boolean): number {
  const fewest = big ? 2 : 1;
  return n > fewest && (n === THREADS || fewer) ? n - 1 : n < THREADS ? n + 1 : 0;
}

const untried = (): Tries => ({ other: 0, at: 0, now: 0, then: 0, wait: LOOK, gap: LOOK, fewer: false, whole: false, mean: BUSY });

const JOINT_KIND: Record<string, number> = { fixed: 0, ball: 1, hinge: 2, slider: 3, rope: 4, spring: 5 };
interface Joint { j: number; kind: number; a: number; b: number }
interface State {
  world: number; dt: number; substeps: number; threads: number; tries: Tries; handles: Map<number, number>; kinds: Map<number, BodyDesc['kind']>; slots: Map<number, number>;
  joints: Map<number, Joint>;
  /** A static body for joints that hold a body to a point in the world. */
  ground?: number;
  /** Where each kinematic body was last sent, and which of them have a speed since, to be taken from them when they stop (`hold`). Box3D keeps
   * the speed, so a world put back without these would let one that stops drift on. */
  sent?: Map<number, Float32Array>; moving?: Set<number>;
}

const copied = (m?: Map<number, Float32Array>): Map<number, Float32Array> => new Map([...(m ?? [])].map(([k, v]) => [k, v.slice()]));

function wrap(st: State): BackendWorld {
  const { world, handles, kinds, slots } = st;
  const keyOf = new Map<number, number>();
  for (const [k, h] of handles) keyOf.set(h, k);
  const sent = copied(st.sent), moving = new Set(st.moving);
  const reslot = (key: number): void => { const slot = slots.get(key); if (slot !== undefined) M._k3_block_update_slot(world, slot); };
  const touched: { key: number; j: number[] }[] = [], pool: { key: number; j: number[] }[] = [];
  const h = (key: number): number => handles.get(key)!;
  const blockOf = (): Float32Array => {
    const p = M._k3_block_data(world) >> 2;
    const n = M._k3_block_count(world) * STRIDE;
    return heap().HEAPF32.subarray(p, p + n);
  };
  return {
    addBody(key: number, b: BodyDesc): void {
      const type = b.kind === 'dynamic' ? 2 : b.kind === 'kinematic' ? 1 : 0;
      const made = M._k3_body_create(world, type, b.at[0], b.at[1], b.at[2], b.rot[0], b.rot[1], b.rot[2], b.rot[3],
        b.vel[0], b.vel[1], b.vel[2], b.spin[0], b.spin[1], b.spin[2], b.damp || 0, b.spinDamp || 0, b.ccd ? 1 : 0, b.walker ? 1 : 0);
      if (made < 0) fail(`a body at (${b.at.join(', ')}) with speed (${b.vel.join(', ')}): Box3D refused it`);
      shapesOf(made, b);
      handles.set(key, made); kinds.set(key, b.kind); keyOf.set(made, key);
      if (type === DYNAMIC) slots.set(key, M._k3_body_slot(made));
    },
    tiles(grid: TileGrid, pieces: TilePiece[]): void {
      if (!pieces.length) return;
      const p = M._malloc(grid.cells.length), [x, y, z] = grid.at;
      heap().HEAPU8.set(grid.cells, p);
      for (const t of pieces) {
        const made = M._k3_body_create(world, 0, x, y, z, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
        if (made < 0) fail(`tiles at (${grid.at.join(', ')}): Box3D refused them`);
        M._k3_shape_tiles(made, p, grid.wide, t.a, t.b, t.n, t.h, t.ground, grid.size, grid.depth, +grid.flat, t.friction, t.bounce);
        handles.set(t.key, made); kinds.set(t.key, 'fixed'); keyOf.set(made, t.key);
      }
      M._free(p);
    },
    triangles(key: number): Float32Array {
      const p = M._k3_body_triangles(h(key)), all = heap().HEAPF32.slice(p >> 2, (p >> 2) + 12 * f64()[S]);
      M._free(p);
      return all;
    },
    removeBody(key: number): void {
      const hb = handles.get(key);
      if (hb === undefined) return;
      // Box3D lets go of the joints that held it.
      for (const [k, jt] of st.joints) if (jt.a === key || jt.b === key) st.joints.delete(k);
      M._k3_body_destroy(hb);
      handles.delete(key); kinds.delete(key); slots.delete(key); keyOf.delete(hb);
      sent.delete(key); moving.delete(key);
    },
    addJoint(key: number, j: JointDesc): void {
      if (j.b === null && st.ground === undefined) st.ground = M._k3_body_create(world, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      const kind = JOINT_KIND[j.kind] ?? 0, s = f64();
      // Frame A is the other body's (or the world's), frame B the joint's own body's.
      s[S] = j.anchorB[0]; s[S + 1] = j.anchorB[1]; s[S + 2] = j.anchorB[2];
      s[S + 3] = j.frameB[0]; s[S + 4] = j.frameB[1]; s[S + 5] = j.frameB[2]; s[S + 6] = j.frameB[3];
      s[S + 7] = j.anchorA[0]; s[S + 8] = j.anchorA[1]; s[S + 9] = j.anchorA[2];
      s[S + 10] = j.frameA[0]; s[S + 11] = j.frameA[1]; s[S + 12] = j.frameA[2]; s[S + 13] = j.frameA[3];
      s[S + 14] = j.length || 0.005; // (Box3D makes no joint of length 0: one that holds a body where it is.)
      if (j.kind === 'spring') {
        // Kiln's stiffness and damping (per unit of length and of speed) as the frequency and damping ratio of a mass of 1 (k3/box3d.patch
        // makes them those of what the spring moves).
        s[S + 15] = Math.sqrt(Math.max(0, j.stiff)) / (2 * Math.PI);
        s[S + 16] = j.stiff > 0 ? j.damp / (2 * Math.sqrt(j.stiff)) : 0;
      }
      const a = j.b === null ? -1 : h(j.b);
      st.joints.set(key, { j: M._k3_joint_create(world, kind, a, h(j.a), st.ground ?? -1), kind, a: j.a, b: j.b ?? Number.NaN });
    },
    removeJoint(key: number): void {
      const held = st.joints.get(key);
      if (!held) return;
      M._k3_joint_destroy(held.j);
      st.joints.delete(key);
    },
    driveJoint(key: number, min: number, max: number, motor: number, power: number): void {
      const held = st.joints.get(key)!;
      M._k3_joint_drive(held.j, held.kind, min, max, motor, power);
    },
    hold(key: number): void {
      if (!moving.delete(key)) return;
      const hb = h(key);
      M._k3_body_set_velocity(hb, 0, 0, 0); M._k3_body_set_spin(hb, 0, 0, 0);
    },
    moveKinematic(key: number, at: number[], put?: boolean, rot?: number[]): void {
      const hb = h(key), q = rot ?? [0, 0, 0, 1];
      let had = sent.get(key);
      const same = !put && had && had[0] === Math.fround(at[0]) && had[1] === Math.fround(at[1]) && had[2] === Math.fround(at[2])
        && had[3] === Math.fround(q[0]) && had[4] === Math.fround(q[1]) && had[5] === Math.fround(q[2]) && had[6] === Math.fround(q[3]);
      if (same) { this.hold(key); return; }
      if (!had) sent.set(key, had = new Float32Array(7));
      had[0] = at[0]; had[1] = at[1]; had[2] = at[2]; had[3] = q[0]; had[4] = q[1]; had[5] = q[2]; had[6] = q[3];
      if (put) {
        M._k3_body_set_transform(hb, at[0], at[1], at[2], q[0], q[1], q[2], q[3]);
        if (moving.delete(key)) { M._k3_body_set_velocity(hb, 0, 0, 0); M._k3_body_set_spin(hb, 0, 0, 0); }
        return;
      }
      M._k3_body_set_target(hb, at[0], at[1], at[2], q[0], q[1], q[2], q[3], st.dt);
      moving.add(key);
    },
    groups: 64,
    filter(key: number, as: Lets): void {
      const hb = handles.get(key);
      if (hb === undefined) return;
      filterBy(as);
      M._k3_body_filter(hb);
      filterBy();
    },
    cast(half: number[], at: number[], dir: number[], max: number, as?: Lets): { dist: number; key: number } | null {
      if (as) filterBy(as);
      // The box is cast `NEAR` smaller all round, so that what Box3D takes for touched is what touches the box: with the box as it is,
      // it met bodies that lay beside or under it a few thousandths off, and a hero on a row of crates stopped at the next one for good.
      // The face ahead then stops `NEAR - SLOP` too late (exact for a face met head on), which the way is made longer by and the answer less.
      const x = Math.min(NEAR, half[0] / 2), y = Math.min(NEAR, half[1] / 2), z = Math.min(NEAR, half[2] / 2);
      // It goes two slops on, as it finds what is round that much later than what is flat (glue.c castHit).
      const late = Math.max(0, (dir[0] ? x : dir[1] ? y : z) - SLOP), way = max + late + 2 * SLOP;
      // The dynamic bodies' hits, each shortening the sweep; the nearest counts, the lowest key among equals. An overlap at the start is 0.
      const n = M._k3_world_cast_box(world, half[0] - x, half[1] - y, half[2] - z, at[0], at[1], at[2], dir[0] * way, dir[1] * way, dir[2] * way, dir[0], dir[1], dir[2]);
      if (as) filterBy();
      const s = f64(); // (after the last call into the module)
      let found: { dist: number; key: number } | null = null;
      for (let i = 0; i < n; i++) {
        const dist = Math.max(0, s[S + 2 * i + 1] * way - late), key = keyOf.get(s[S + 2 * i])!;
        if (dist > max) continue;
        if (!found || dist < found.dist || (dist === found.dist && key < found.key)) found = { dist, key };
      }
      return found;
    },
    push(key: number, impulse: number[], at?: number[]): void {
      if (at) M._k3_body_impulse(h(key), impulse[0], impulse[1], impulse[2], at[0], at[1], at[2], 0);
      else M._k3_body_impulse(h(key), impulse[0], impulse[1], impulse[2], 0, 0, 0, 1);
      // The block says what the body is now (a push after the step, by a mover it ran into, is read straight after).
      reslot(key);
    },
    place(key: number, at: number[] | null, rot: number[] | null, vel: number[] | null, spin: number[] | null): void {
      const hb = h(key);
      if (at || rot) {
        M._k3_body_state(hb);
        const s = f64();
        const p = at ?? [s[S], s[S + 1], s[S + 2]], q = rot ?? [s[S + 3], s[S + 4], s[S + 5], s[S + 6]];
        M._k3_body_set_transform(hb, p[0], p[1], p[2], q[0], q[1], q[2], q[3]);
      }
      if (vel) M._k3_body_set_velocity(hb, vel[0], vel[1], vel[2]);
      if (spin) M._k3_body_set_spin(hb, spin[0], spin[1], spin[2]);
      M._k3_body_set_awake(hb, 1);
      reslot(key);
    },
    mass(key: number): number { return M._k3_body_mass(h(key)); },
    step(): void {
      const big = slots.size >= PAR_MIN;
      // (A big world that was calm goes back to as many when it is busy again. Where big worlds are not timed there is no mean to ask.)
      if (big && !st.tries.whole && THREADS > 1 && (TRY < 1 || st.tries.mean >= BUSY)) { st.threads = hand(world, first); st.tries = { ...untried(), whole: true }; }
      else if (slots.size < FEW && st.threads > 1 && TRY >= 0.5) { st.threads = hand(world, 1); st.tries = untried(); }
      // (Workers that are not up yet would make the more threads look slow.)
      if (THREADS === 1 || slots.size < FEW || TRY < (big ? 1 : 0.5) || (!isNode && READY < Math.max(st.threads, st.tries.other) - 1)) M._k3_world_step(world, st.dt, st.substeps);
      else {
        const began = performance.now();
        M._k3_world_step(world, st.dt, st.substeps);
        const ms = performance.now() - began, n = st.tries;
        n.mean += (ms - n.mean) / 16;
        if (!n.other) {
          if (n.mean < BUSY / 2 && (st.threads > 1 || n.gap > LOOK)) {
            if (st.threads > 1) st.threads = hand(world, 1);
            st.tries = { ...untried(), mean: n.mean };
          } else if (--n.wait === 0) {
            n.wait = n.gap; n.now = n.then = n.at = 0;
            if (n.mean >= (st.threads > 1 ? BUSY / 2 : BUSY)) n.other = tried(st.threads, n.fewer, big);
            // A page starts the worker it lacks now, and the try waits until it is up.
            if (n.other > st.threads) M._k3_threads?.(n.other);
          }
        } else {
          if (n.at >= 4 && n.at < 12) n.then += ms; else n.now += ms;
          n.at++;
          // (One step at twice the time of the four before is enough to leave more threads than the machine has cores.)
          const slower = n.at === 8 && n.then > 1.1 * n.now || n.at > 4 && n.at < 8 && ms > n.now / 2;
          if (n.at === 4) hand(world, n.other);
          else if (n.at === 12 || slower) hand(world, st.threads);
          if (n.at === 16 || slower) {
            const better = n.then < 0.9 * n.now;
            n.fewer = better === (n.other < st.threads);
            if (better) { st.threads = hand(world, n.other); if (big) first = st.threads; }
            n.gap = better ? LOOK : Math.min(LATEST, 4 * n.gap); n.wait = n.gap; n.now = n.other = 0;
          }
        }
      }
      if (PROFILE) { M._k3_world_profile(world); const s = f64(); for (let i = 0; i < 23; i++) PROFILE[i] += s[S + i]; profiled++; if (env?.KILN_BOX3D_PROFILE === 'steps') { const err = (globalThis as unknown as { process: { stderr: { write(s: string): void } } }).process.stderr; err.write(`step ${profiled}: ${[...s.subarray(S, S + 23)].map((v) => v.toFixed(2)).join(' ')}\n`); const c = M as unknown as { _k3_world_colors?(w: number): void }; if (c._k3_world_colors) { c._k3_world_colors(world); err.write(`colors ${[...f64().subarray(S, S + 24)].join(' ')}\n`); } } }
    },
    near: NEAR,
    braced(key: number): number[] {
      const me = h(key), n = M._k3_body_contacts(me), s = f64(), sum = BRACED;
      sum[0] = sum[1] = sum[2] = 0;
      for (let i = 0; i < n; i++) {
        const o = S + 8 * i, first = s[o] === me;
        if (s[o + (first ? 3 : 2)] !== 0) continue;
        // The normal goes from A to B: what A gives B goes along it, what B gives A against it.
        const k = first ? -s[o + 7] : s[o + 7];
        sum[0] += k * s[o + 4]; sum[1] += k * s[o + 5]; sum[2] += k * s[o + 6];
      }
      return sum;
    },
    touching(key: number): { key: number; j: number[] }[] {
      const n = M._k3_body_contacts(h(key));
      if (!n) return NONE;
      const s = f64(), mine = h(key);
      let count = 0;
      for (let i = 0; i < n; i++) {
        const r = S + 8 * i, aMine = s[r] === mine;
        if (s[aMine ? r + 3 : r + 2] !== DYNAMIC) continue;
        const other = keyOf.get(s[aMine ? r + 1 : r])!, k = s[r + 7];
        if (!k) continue;
        // As the box2d backend: the normal points from A to B, so what B gives A goes against it, and what A gives B along it.
        const sign = aMine ? -1 : 1;
        const t = pool[count] ??= { key: 0, j: [0, 0, 0] };
        t.key = other; t.j[0] = s[r + 4] * k * sign; t.j[1] = s[r + 5] * k * sign; t.j[2] = s[r + 6] * k * sign;
        touched[count++] = t;
      }
      if (!count) return NONE;
      touched.length = count;
      // The same body may touch through several manifolds: summed, lowest key first.
      touched.sort((a, b) => a.key - b.key);
      let m = 0;
      for (let i = 0; i < count; i++) {
        const t = touched[i];
        if (m && touched[m - 1].key === t.key) { const u = touched[m - 1]; u.j[0] += t.j[0]; u.j[1] += t.j[1]; u.j[2] += t.j[2]; }
        else touched[m++] = t;
      }
      touched.length = m;
      return touched;
    },
    contacts(key: number, out: number[]): void {
      out[0] = out[1] = out[2] = 0;
      const mine = h(key), n = M._k3_body_contacts(mine), s = f64();
      for (let i = 0; i < n; i++) {
        const r = S + 8 * i, sign = s[r] === mine ? -1 : 1, k = s[r + 7];
        out[0] += s[r + 4] * k * sign; out[1] += s[r + 5] * k * sign; out[2] += s[r + 6] * k * sign;
      }
      out[3] = s[S + 8 * n];
    },
    read(key: number, out: Float64Array): void {
      M._k3_body_state(h(key));
      const s = f64();
      for (let i = 0; i < 13; i++) out[i] = s[S + i];
    },
    asleep(key: number): boolean { return !M._k3_body_awake(h(key)); },
    hash(): number {
      M._k3_block_update(world);
      const all = blockOf(), mine = new Float32Array(slots.size * 13);
      let n = 0;
      for (const slot of slots.values()) { mine.set(all.subarray(slot * STRIDE, slot * STRIDE + 13), n); n += 13; }
      return fnv(new Uint8Array(mine.buffer));
    },
    save(): { bytes: number; state: unknown } {
      const p = M._k3_world_save(world), n = f64()[S];
      const image = heap().HEAPU8.slice(p, p + n);
      M._free(p);
      return { bytes: n, state: { image, dt: st.dt, substeps: st.substeps, handles: new Map(handles), kinds: new Map(kinds), slots: new Map(slots), joints: new Map(st.joints), ground: st.ground, sent: copied(sent), moving: new Set(moving) } };
    },
    spaceFixed: (): Int32Array => { const p = M._k3_block_fixed(world) >> 2, n = M._k3_block_count(world) * STRIDE; return heap().HEAP32.subarray(p, p + n); },
    slot: (key: number): number => slots.get(key) ?? -1,
    free(): void { M._k3_world_destroy(world); },
  };
}

const backend: Backend = {
  name: 'box3d',
  most: 128,   // B3_MAX_WORLDS
  create(gravity: number[], dt: number, substeps = SUBSTEPS): BackendWorld {
    return wrap({ world: M._k3_world_create(gravity[0], gravity[1], gravity[2], 1), dt, substeps, threads: 1, tries: untried(), handles: new Map(), kinds: new Map(), slots: new Map(), joints: new Map() });
  },
  restore(state: unknown): BackendWorld {
    const st = state as { image: Uint8Array; dt: number; substeps: number; handles: Map<number, number>; kinds: Map<number, BodyDesc['kind']>; slots: Map<number, number>; joints: Map<number, Joint>; ground?: number; sent: Map<number, Float32Array>; moving: Set<number> };
    const p = M._malloc(st.image.length);
    heap().HEAPU8.set(st.image, p);
    const world = M._k3_world_restore(p, st.image.length);
    M._free(p);
    if (world < 0) fail('restoring this saved world (made by another build)');
    // The same bodies and joints, numbered in the new world.
    const move = (x: number): number => (world << 20) | (x & 0xFFFFF);
    const handles = new Map([...st.handles].map(([k, x]) => [k, move(x)]));
    const joints = new Map([...st.joints].map(([k, jt]) => [k, { ...jt, j: move(jt.j) }]));
    let dynamic = 0;
    for (const kind of st.kinds.values()) if (kind === 'dynamic') dynamic++;
    const threads = dynamic >= PAR_MIN && THREADS > 1 ? hand(world, first) : 1;
    return wrap({ world, dt: st.dt, substeps: st.substeps, threads, tries: { ...untried(), whole: threads > 1 }, handles, kinds: new Map(st.kinds), slots: new Map(st.slots), joints, ground: st.ground === undefined ? undefined : move(st.ground), sent: st.sent, moving: st.moving });
  },
};
export default backend;
