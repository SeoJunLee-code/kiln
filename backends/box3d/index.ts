// Box3D as a Kiln 3D rigid-body backend (experiment, docs/EXP-TICK3D-2026-12-19.ko.md): Box3D (erincatto/box3d, MIT)
// built to WebAssembly with Kiln's glue by k3/build.sh (kbox3d.mjs + kbox3d.wasm, committed). Like the box2d backend it
// keeps every dynamic body's state in one block (`spaceFixed`, 16 values a body in Kiln's fixed-point, written in C
// from Box3D's own finalize stage), which src/rigid.ts reads into the components without asking body by body.
//
// What this first slice does not have yet (each throws K130 when a scene asks for it): joints, triangle meshes,
// saving and restoring a world.
//
// Threads: KILN_PHYS_THREADS=K gives a world with PAR_MIN dynamic bodies or more K workers (Box3D's own scheduler on
// Emscripten's pthreads). The hash does not change with K.
import type { Backend, BackendWorld, BodyDesc, JointDesc } from '../../src/physics.ts';
import { KilnFail } from '../../src/scene.ts';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
interface K3 {
  HEAPF32: Float32Array; HEAPF64: Float64Array; HEAP32: Int32Array; UTF8ToString(p: number): string;
  _k3_scratch(): number; _k3_build(): number;
  _k3_world_create(gx: number, gy: number, gz: number, workers: number): number; _k3_world_destroy(w: number): void; _k3_world_workers(w: number, n: number): void; _k3_threads?(n: number): void;
  _k3_world_step(w: number, dt: number, sub: number): void;
  _k3_block_update(w: number): void; _k3_block_update_slot(w: number, slot: number): void; _k3_block_data(w: number): number; _k3_block_fixed(w: number): number; _k3_block_count(w: number): number;
  _k3_body_create(w: number, type: number, x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number,
    vx: number, vy: number, vz: number, wx: number, wy: number, wz: number, damp: number, spinDamp: number, bullet: number): number;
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
  _k3_world_cast_box(w: number, hx: number, hy: number, hz: number, ox: number, oy: number, oz: number, tx: number, ty: number, tz: number, dx: number, dy: number, dz: number): number;
}
// KILN_BOX3D_DIR: another build's folder (k3/build.sh with K3_OUT), for comparing two builds.
const factory = (await import(env?.KILN_BOX3D_DIR ? `file://${env.KILN_BOX3D_DIR.replace(/\/?$/, '/')}kbox3d.mjs` : new URL('./kbox3d.mjs', import.meta.url).href)).default as (opts: Record<string, unknown>) => Promise<K3>;
// The pool's threads are started with the module (one less than the threads a step runs on: the caller is one).
const M = await factory({ k3Threads: Math.max(0, Math.max(1, Number(env?.KILN_PHYS_THREADS ?? 1) | 0) - 1) });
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
const THREADS = Math.max(1, Number(env?.KILN_PHYS_THREADS ?? 1) | 0);
/** Dynamic bodies from which a world is solved on the threads (KILN_BOX3D_PAR_MIN, for tests): a smaller one costs more to hand out than it saves. */
const PAR_MIN = Math.max(1, Number(env?.KILN_BOX3D_PAR_MIN ?? 3000) | 0);
/** Box3D's own default (its benchmarks and samples). */
const SUBSTEPS = 4;
export const STRIDE = 16;
const S = M._k3_scratch() >> 3;
// Memory can grow: the views are taken again each time.
const f64 = (): Float64Array => M.HEAPF64;

const fail = (what: string): never => {
  throw new KilnFail([{ code: 'K130', file: 'scene', line: 0, msg: `physics=box3d cannot do ${what} yet (docs/EXP-TICK3D-2026-12-19.ko.md)`, hint: 'use physics=rapier' }]);
};
function fnv(bytes: Uint8Array, h = 0x811c9dc5): number {
  for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
const NONE: { key: number; j: number[] }[] = [];
const DYNAMIC = 2;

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
function shapesOf(h: number, b: BodyDesc): void {
  const [hx, hy, hz] = b.half;
  if (b.mesh) fail('a triangle mesh');
  if (b.hull) { for (const pts of b.hull) hullShape(h, pts, b); return; }
  if (b.shape === 'ball') M._k3_shape_sphere(h, hx, b.density, b.friction, b.bounce);
  else if (b.shape === 'capsule') M._k3_shape_capsule(h, Math.max(0, hy - hx), hx, b.density, b.friction, b.bounce);
  else if (b.shape === 'cylinder') hullShape(h, roundPts(hx, hy, hx), b);
  else if (b.shape === 'cone') hullShape(h, roundPts(hx, hy, 0), b);
  else M._k3_shape_box(h, hx, hy, hz, b.density, b.friction, b.bounce);
}

interface State { world: number; dt: number; threaded?: boolean; handles: Map<number, number>; kinds: Map<number, BodyDesc['kind']>; slots: Map<number, number> }

function wrap(st: State): BackendWorld {
  const { world, handles, kinds, slots } = st;
  const keyOf = new Map<number, number>();
  for (const [k, h] of handles) keyOf.set(h, k);
  const sent = new Map<number, Float32Array>(), moving = new Set<number>();
  const reslot = (key: number): void => { const slot = slots.get(key); if (slot !== undefined) M._k3_block_update_slot(world, slot); };
  const touched: { key: number; j: number[] }[] = [], pool: { key: number; j: number[] }[] = [];
  const h = (key: number): number => handles.get(key)!;
  const blockOf = (): Float32Array => {
    const p = M._k3_block_data(world) >> 2;
    return M.HEAPF32.subarray(p, p + M._k3_block_count(world) * STRIDE);
  };
  return {
    addBody(key: number, b: BodyDesc): void {
      const type = b.kind === 'dynamic' ? 2 : b.kind === 'kinematic' ? 1 : 0;
      const made = M._k3_body_create(world, type, b.at[0], b.at[1], b.at[2], b.rot[0], b.rot[1], b.rot[2], b.rot[3],
        b.vel[0], b.vel[1], b.vel[2], b.spin[0], b.spin[1], b.spin[2], b.damp || 0, b.spinDamp || 0, b.ccd ? 1 : 0);
      shapesOf(made, b);
      handles.set(key, made); kinds.set(key, b.kind); keyOf.set(made, key);
      if (type === DYNAMIC) slots.set(key, M._k3_body_slot(made));
    },
    removeBody(key: number): void {
      const hb = handles.get(key);
      if (hb === undefined) return;
      M._k3_body_destroy(hb);
      handles.delete(key); kinds.delete(key); slots.delete(key); keyOf.delete(hb);
      sent.delete(key); moving.delete(key);
    },
    addJoint(_key: number, _j: JointDesc): void { fail('joints'); },
    removeJoint(): void {},
    driveJoint(): void { fail('joints'); },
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
    cast(half: number[], at: number[], dir: number[], max: number): { dist: number; key: number } | null {
      // The dynamic bodies' hits, each shortening the sweep; the nearest counts, the lowest key among equals.
      const n = M._k3_world_cast_box(world, half[0], half[1], half[2], at[0], at[1], at[2], dir[0] * max, dir[1] * max, dir[2] * max, dir[0], dir[1], dir[2]), s = f64();
      let found: { dist: number; key: number } | null = null;
      for (let i = 0; i < n; i++) {
        const dist = s[S + 2 * i + 1] * max, key = keyOf.get(s[S + 2 * i])!;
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
      if (THREADS > 1 && !st.threaded && slots.size >= PAR_MIN) { M._k3_threads?.(THREADS); M._k3_world_workers(world, THREADS); st.threaded = true; }
      M._k3_world_step(world, st.dt, SUBSTEPS);
      if (PROFILE) { M._k3_world_profile(world); const s = f64(); for (let i = 0; i < 23; i++) PROFILE[i] += s[S + i]; profiled++; if (env?.KILN_BOX3D_PROFILE === 'steps') (globalThis as unknown as { process: { stderr: { write(s: string): void } } }).process.stderr.write(`step ${profiled}: ${[...s.subarray(S, S + 23)].map((v) => v.toFixed(2)).join(' ')}\n`); }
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
        // As the box2d backend: the normal points from A to B.
        const sign = aMine ? -1 : 1;
        const t = pool[count] ??= { key: 0, j: [0, 0, 0] };
        t.key = other; t.j[0] = s[r + 4] * k * -sign; t.j[1] = s[r + 5] * k * -sign; t.j[2] = s[r + 6] * k * -sign;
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
    save(): { bytes: number; state: unknown } { return fail('saving a world (solve, rewind, net)'); },
    spaceFixed: (): Int32Array => { const p = M._k3_block_fixed(world) >> 2; return M.HEAP32.subarray(p, p + M._k3_block_count(world) * STRIDE); },
    slot: (key: number): number => slots.get(key) ?? -1,
    free(): void { M._k3_world_destroy(world); },
  };
}

const backend: Backend = {
  name: 'box3d',
  create(gravity: number[], dt: number): BackendWorld {
    return wrap({ world: M._k3_world_create(gravity[0], gravity[1], gravity[2], 1), dt, handles: new Map(), kinds: new Map(), slots: new Map() });
  },
  restore(): BackendWorld { return fail('restoring a saved world'); },
};
export default backend;
