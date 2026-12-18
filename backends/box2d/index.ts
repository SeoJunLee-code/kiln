// Box2D v3 as Kiln's 2D rigid-body backend: bodies on the x/y plane, turning about z.
// The WebAssembly build of box2d3-wasm, pinned to one version: the same steps give the same bits on
// every machine and with any number of threads (docs/PHYSBACKEND-2026-12-18.ko.md: six scenes, three
// OSes, one and four threads, one hash each), which is what lets a physics scene keep a state hash.
//
// Unlike the Rapier backend this one is planar (`planar`): src/flat.ts leaves its worlds alone, and
// after each step the state of every dynamic body is in one float32 block (`block`, Box2D's own
// BodyStateBuffer updated from the step's move events in one call), which src/rigid.ts reads into the
// components without asking body by body.
//
// Build: `deluxe` (SIMD + threads) under Node and in a cross-origin-isolated page, else `compat`
// (neither). KILN_PHYS_THREADS=K (Node) solves each step of a world with PAR_MIN dynamic bodies or more on K
// threads (a smaller one costs more to hand out than it saves); the hash does not change.
import type { Backend, BackendWorld, BodyDesc, JointDesc } from '../../src/physics.ts';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
const isolated = (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated;
const variant = env?.KILN_BOX2D_BUILD ?? (env || isolated ? 'deluxe' : 'compat');
// The package's own entry files (its export map names them `box2d3-wasm/deluxe` and `/compat`).
const factory = (await (variant === 'compat' ? import('box2d3-wasm/compat') : import('box2d3-wasm/deluxe'))).default as (o?: unknown) => Promise<any>;
const B: any = await factory();
const THREADS = Math.max(1, Number(env?.KILN_PHYS_THREADS ?? 1) | 0);
const tasks: any = THREADS > 1 ? new B.TaskSystem(THREADS) : null;
/** Dynamic bodies from which a world is solved on the threads (KILN_BOX2D_PAR_MIN, for tests). */
const PAR_MIN = Math.max(1, Number(env?.KILN_BOX2D_PAR_MIN ?? 1000) | 0);
const DYNAMIC = B.b2BodyType.b2_dynamicBody, KINEMATIC = B.b2BodyType.b2_kinematicBody, STATIC = B.b2BodyType.b2_staticBody;
/** Substeps a step: Box2D's own default (its benchmarks and samples use 4). */
const SUBSTEPS = 4;
/** Values a body in the state block: x, y, cos, sin, vx, vy, spin, awake. */
export const STRIDE: number = B.B2_BODY_STATE_STRIDE;
const P: number = B.b2Scratch_GetPointer();
let heap = new Float64Array(B.HEAPU8.buffer), pages = B.b2Heap_GetPageCount();
/** The scratch block as float64, made again when the heap grew (that leaves the old view empty). */
const scratch = (): Float64Array => {
  const n = B.b2Heap_GetPageCount();
  if (n !== pages || heap.buffer !== B.HEAPU8.buffer || !heap.length) { B.b2Heap_RefreshViews(); heap = new Float64Array(B.HEAPU8.buffer); pages = n; }
  return heap;
};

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

/** A convex hull of points (x, y), counter-clockwise, at most 8 corners (Box2D's limit): the corners that add least are left out. */
function hull2(pts: number[]): number[] {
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

/** One shape for the body: the 2D outline of its 3D shape, with the density that keeps its 3D mass. */
function shapesOf(id: any, b: BodyDesc): void {
  const [hx, hy, hz] = b.half;
  const sd = B.b2DefaultShapeDef();
  sd.material.friction = b.friction;
  sd.material.restitution = b.bounce;
  const poly = (corners: number[], density: number): void => {
    const h = hull2(corners);
    if (h.length < 6) return;
    sd.density = density;
    const pts = [];
    for (let i = 0; i < h.length; i += 2) pts.push(new B.b2Vec2(h[i], h[i + 1]));
    const hullOf = B.b2ComputeHull(pts);
    for (const v of pts) v.delete();
    if (!hullOf.count) { hullOf.delete(); return; }
    const pg = B.b2MakePolygon(hullOf, 0);
    B.b2CreatePolygonShape(id, sd, pg);
    pg.delete(); hullOf.delete();
  };
  // Lengths are the body's own; a box or a hull weighs what its depth (2 hz) makes it weigh.
  if (b.mesh || b.hull) {
    const sets = b.mesh ? [b.mesh.pts] : b.hull!;
    for (const at of sets) {
      const xy: number[] = [];
      for (let i = 0; i + 2 < at.length; i += 3) xy.push(at[i], at[i + 1]);
      poly(xy, b.density * 2 * hz);
    }
  } else if (b.shape === 'ball') {
    const c = new B.b2Circle(); c.center.Set(0, 0); c.radius = hx;
    sd.density = (b.density * 4 * hx) / 3;
    B.b2CreateCircleShape(id, sd, c); c.delete();
  } else if (b.shape === 'capsule') {
    // Standing along y; its height includes its round ends. Same mass as the 3D capsule.
    const r = hx, l = Math.max(0, hy - hx), cap = new B.b2Capsule();
    cap.center1.Set(0, -l); cap.center2.Set(0, l); cap.radius = r;
    const v3 = Math.PI * r * r * 2 * l + (4 / 3) * Math.PI * r ** 3, a2 = 4 * r * l + Math.PI * r * r;
    sd.density = (b.density * v3) / a2;
    B.b2CreateCapsuleShape(id, sd, cap); cap.delete();
  } else if (b.shape === 'cylinder') {
    poly([-hx, -hy, hx, -hy, hx, hy, -hx, hy], (b.density * Math.PI * hx) / 2);
  } else if (b.shape === 'cone') {
    poly([-hx, -hy, hx, -hy, 0, hy], (b.density * Math.PI * hx) / 3);
  } else {
    const box = B.b2MakeBox(hx, hy);
    sd.density = b.density * 2 * hz;
    B.b2CreatePolygonShape(id, sd, box); box.delete();
  }
  sd.delete();
}

const NONE: { key: number; j: number[] }[] = [{ key: 0, j: [0, 0, 0] }];
NONE.length = 0;
/** The key of the body that stands for the world in joints; below every entity and tile key. */
const GROUND = Number.MIN_SAFE_INTEGER;
const CS = [1, 0];

interface Held { id: any; a: number; b: number; kind: string }
interface State {
  world: any; dt: number; gravity: number[];
  /** Solved on the threads (PAR_MIN). */
  threaded?: boolean;
  /** Body ids by key, in the order they were added; each body's kind and its z (Box2D has none). */
  bodies: Map<number, any>; kinds: Map<number, BodyDesc['kind']>; zs: Map<number, number>;
  /** Dynamic bodies' slots in the state block. */
  slots: Map<number, number>; buf: any;
  joints: Map<number, Held>;
}

function makeWorld(gravity: number[], threaded = false): any {
  const def = B.b2DefaultWorldDef();
  def.gravity.Set(gravity[0], gravity[1]);
  def.workerCount = threaded ? THREADS : 1;
  const w = threaded ? B.b2CreateThreadedWorld(def, tasks) : B.b2CreateWorld(def);
  def.delete();
  return w;
}

function wrap(s: State): BackendWorld {
  const { bodies, kinds, zs, slots, joints } = s;
  let buf = s.buf, world = s.world, threaded = !!s.threaded, removed = false;
  /**
   * Onto the threads, once the world has grown to PAR_MIN dynamic bodies: the same state in a threaded world
   * (a snapshot, exact), every id told its new world, the slots of the state block as they were (only while
   * no body has left, so that adding them again in slot order gives each the same slot).
   */
  const rethread = (): void => {
    const snap: Uint8Array = B.b2World_GetSnapshot(world).slice();
    const next = makeWorld(s.gravity, true);
    if (!B.b2World_RestoreFromSnapshot(next, snap)) { B.b2DestroyWorld(next); removed = true; return; }
    B.b2DestroyWorld(world);
    world = next;
    const w0 = world.index1 - 1;
    for (const b of bodies.values()) b.world0 = w0;
    for (const j of joints.values()) j.id.world0 = w0;
    const order = [...slots].sort((a, b) => a[1] - b[1]);
    buf.delete();
    buf = new B.BodyStateBuffer(Math.max(64, order.length));
    for (const [k] of order) buf.Add(bodies.get(k));
    buf.Update();
    blockPtr = -1; threaded = true;
  };
  // Where each kinematic body was last sent, as Box2D holds it (x, y, cos, sin), and those moving towards it.
  const sent = new Map<number, Float32Array>(), moving = new Set<number>();
  // Dynamic bodies put somewhere or given a speed since the last step: their slots are read again after it.
  const placed = new Set<number>();
  let block = new Float32Array(0), blockPtr = -1, blockPages = -1;
  const blockOf = (): Float32Array => {
    const ptr = buf.GetDataPointer(), n = B.b2Heap_GetPageCount();
    if (ptr !== blockPtr || n !== blockPages || block.buffer !== B.HEAPU8.buffer) {
      B.b2Heap_RefreshViews();
      block = new Float32Array(B.HEAPU8.buffer, ptr, buf.GetCount() * STRIDE);
      blockPtr = ptr; blockPages = n;
    }
    return block;
  };
  const touched: { key: number; j: number[] }[] = [], pool: { key: number; j: number[] }[] = [];
  // A body's key by Box2D's index of it (user data is not relied on: kept by a snapshot or not, the index is).
  const keyOf = new Map<number, number>();
  for (const [k, b] of bodies) keyOf.set(b.index1, k);
  const keyOfBody = (b: any): number => keyOf.get(b.index1)!;
  const keyOfShape = (shapeId: any): number => keyOfBody(B.b2Shape_GetBody(shapeId));
  const id = (key: number): any => bodies.get(key);
  return {
    planar: true,
    addBody(key: number, b: BodyDesc): void {
      const bd = B.b2DefaultBodyDef();
      bd.type = b.kind === 'dynamic' ? DYNAMIC : b.kind === 'kinematic' ? KINEMATIC : STATIC;
      bd.position.Set(b.at[0], b.at[1]);
      cosSin(b.rot, CS);
      bd.rotation.c = CS[0]; bd.rotation.s = CS[1];
      if (b.kind === 'dynamic') {
        bd.linearVelocity.Set(b.vel[0], b.vel[1]);
        bd.angularVelocity = b.spin[2];
        if (b.damp) bd.linearDamping = b.damp;
        if (b.spinDamp) bd.angularDamping = b.spinDamp;
        if (b.ccd) bd.isBullet = true;
      }
      bd.userData = key >>> 0;
      const made = B.b2CreateBody(world, bd);
      bd.delete();
      shapesOf(made, b);
      bodies.set(key, made); kinds.set(key, b.kind); zs.set(key, b.at[2]); keyOf.set(made.index1, key);
      if (b.kind === 'dynamic') { slots.set(key, buf.Add(made)); blockPtr = -1; }
    },
    removeBody(key: number): void {
      const b = id(key);
      if (!b) return;
      for (const [k, j] of joints) if (j.a === key || j.b === key) joints.delete(k);
      const slot = slots.get(key);
      if (slot !== undefined) { buf.Remove(slot); slots.delete(key); removed = true; }
      B.b2DestroyBody(b);
      keyOf.delete(b.index1);
      bodies.delete(key); kinds.delete(key); zs.delete(key);
      sent.delete(key); moving.delete(key); placed.delete(key);
    },
    addJoint(key: number, j: JointDesc): void {
      if (j.b === null && !bodies.has(GROUND)) {
        const bd = B.b2DefaultBodyDef();
        bd.userData = GROUND >>> 0;
        const g = B.b2CreateBody(world, bd);
        bodies.set(GROUND, g); keyOf.set(g.index1, GROUND);
        bd.delete();
      }
      // The other body is Box2D's first, so that angles, distances and motors read as this one's (as with Rapier).
      const a = id(j.b ?? GROUND), b = id(j.a);
      const frame = (def: any): void => {
        def.base.bodyIdA = a; def.base.bodyIdB = b;
        def.base.localFrameA.p.Set(j.anchorB[0], j.anchorB[1]);
        def.base.localFrameB.p.Set(j.anchorA[0], j.anchorA[1]);
        cosSin(j.frameB, CS); def.base.localFrameA.q.c = CS[0]; def.base.localFrameA.q.s = CS[1];
        cosSin(j.frameA, CS); def.base.localFrameB.q.c = CS[0]; def.base.localFrameB.q.s = CS[1];
        def.base.collideConnected = false;
      };
      let made: any;
      if (j.kind === 'fixed') { const d = B.b2DefaultWeldJointDef(); frame(d); made = B.b2CreateWeldJoint(world, d); d.delete(); }
      else if (j.kind === 'slider') { const d = B.b2DefaultPrismaticJointDef(); frame(d); made = B.b2CreatePrismaticJoint(world, d); d.delete(); }
      else if (j.kind === 'rope' || j.kind === 'spring') {
        const d = B.b2DefaultDistanceJointDef(); frame(d);
        d.length = j.length;
        if (j.kind === 'rope') { d.enableSpring = true; d.hertz = 0; d.enableLimit = true; d.minLength = 0; d.maxLength = j.length; }
        else {
          // Kiln's stiffness and damping (per unit of length and of speed) as Box2D's frequency and damping ratio, by this body's mass.
          const m = B.b2Body_GetMass(b) || 1;
          d.enableSpring = true;
          d.hertz = Math.sqrt(Math.max(0, j.stiff) / m) / (2 * Math.PI);
          d.dampingRatio = j.stiff > 0 ? j.damp / (2 * Math.sqrt(j.stiff * m)) : 0;
        }
        made = B.b2CreateDistanceJoint(world, d); d.delete();
      } else { const d = B.b2DefaultRevoluteJointDef(); frame(d); made = B.b2CreateRevoluteJoint(world, d); d.delete(); }
      joints.set(key, { id: made, a: j.a, b: j.b ?? GROUND, kind: j.kind });
    },
    removeJoint(key: number): void {
      const j = joints.get(key);
      if (!j) return;
      B.b2DestroyJoint(j.id, true);
      joints.delete(key);
    },
    driveJoint(key: number, min: number, max: number, motor: number, power: number): void {
      const held = joints.get(key)!, j = held.id;
      if (held.kind === 'hinge' || held.kind === 'ball') {
        B.b2RevoluteJoint_EnableLimit(j, min < max);
        if (min < max) B.b2RevoluteJoint_SetLimits(j, min, max);
        B.b2RevoluteJoint_EnableMotor(j, power > 0);
        B.b2RevoluteJoint_SetTargetMotorSpeed(j, motor);
        B.b2RevoluteJoint_SetMaxMotorTorque(j, power > 0 ? power : 0);
      } else if (held.kind === 'slider') {
        B.b2PrismaticJoint_EnableLimit(j, min < max);
        if (min < max) B.b2PrismaticJoint_SetLimits(j, min, max);
        B.b2PrismaticJoint_EnableMotor(j, power > 0);
        B.b2PrismaticJoint_SetTargetMotorSpeed(j, motor);
        B.b2PrismaticJoint_SetMaxMotorForce(j, power > 0 ? power : 0);
      }
      B.b2Joint_WakeBodies(j);
    },
    hold(key: number): void {
      if (!moving.delete(key)) return;
      const b = id(key);
      B.b2Body_SetLinearVelocityXY(b, 0, 0);
      B.b2Body_SetAngularVelocity(b, 0);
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
        B.b2Body_SetTransformXY(b, at[0], at[1], CS[0], CS[1]);
        if (moving.delete(key)) { B.b2Body_SetLinearVelocityXY(b, 0, 0); B.b2Body_SetAngularVelocity(b, 0); }
        return;
      }
      B.b2Body_SetTargetTransformXY(b, at[0], at[1], CS[0], CS[1], s.dt, true);
      moving.add(key);
    },
    cast(half: number[], at: number[], dir: number[], max: number): { dist: number; key: number } | null {
      const proxy = new B.b2ShapeProxy(), v = new B.b2Vec2(0, 0);
      const corners = [-half[0], -half[1], half[0], -half[1], half[0], half[1], -half[0], half[1]];
      for (let i = 0; i < 4; i++) { v.Set(corners[2 * i], corners[2 * i + 1]); proxy.setPoint(i, v); }
      proxy.count = 4; proxy.radius = 0;
      const origin = new B.b2Vec2(at[0], at[1]), along = new B.b2Vec2(dir[0] * max, dir[1] * max), filter = B.b2DefaultQueryFilter();
      let found: { dist: number; key: number } | null = null;
      // The callback is handed one result (shapeId, point, normal, fraction) and answers how far on to look.
      B.b2World_CastShape(world, origin, proxy, along, filter, (hit: any): number => {
        const body = B.b2Shape_GetBody(hit.shapeId), normal = hit.normal, fraction = hit.fraction as number;
        if (B.b2Body_GetType(body) !== DYNAMIC) return -1;
        // Already overlapping: stopped only if it moves further in.
        if (fraction === 0 && normal.x * dir[0] + normal.y * dir[1] >= 0) return -1;
        const dist = fraction * max, key = keyOfBody(body);
        if (!found || dist < found.dist || (dist === found.dist && key < found.key)) found = { dist, key };
        return fraction;
      });
      proxy.delete(); v.delete(); origin.delete(); along.delete(); filter.delete();
      return found;
    },
    push(key: number, impulse: number[], at?: number[]): void {
      const b = id(key);
      if (at) B.b2Body_ApplyLinearImpulseXY(b, impulse[0], impulse[1], at[0], at[1], true);
      else B.b2Body_ApplyLinearImpulseToCenterXY(b, impulse[0], impulse[1], true);
    },
    place(key: number, at: number[] | null, rot: number[] | null, vel: number[] | null, spin: number[] | null): void {
      const b = id(key);
      if (at || rot) {
        let x: number, y: number;
        if (at) { x = at[0]; y = at[1]; zs.set(key, at[2]); } else { B.b2Body_GetPositionInto(b, P); const h = scratch(); x = h[P >> 3]; y = h[(P >> 3) + 1]; }
        if (rot) cosSin(rot, CS); else { B.b2Body_GetRotationInto(b, P); const h = scratch(); CS[0] = h[P >> 3]; CS[1] = h[(P >> 3) + 1]; }
        B.b2Body_SetTransformXY(b, x, y, CS[0], CS[1]);
      }
      if (vel) B.b2Body_SetLinearVelocityXY(b, vel[0], vel[1]);
      if (spin) B.b2Body_SetAngularVelocity(b, spin[2]);
      B.b2Body_SetAwake(b, true);
      placed.add(key);
    },
    mass(key: number): number { return B.b2Body_GetMass(id(key)); },
    step(): void {
      if (tasks && !threaded && !removed && slots.size >= PAR_MIN) rethread();
      B.b2World_Step(world, s.dt, SUBSTEPS);
      buf.UpdateMoved(world);
      if (placed.size) { for (const k of placed) { const slot = slots.get(k); if (slot !== undefined) buf.UpdateSlot(slot); } placed.clear(); }
    },
    touching(key: number): { key: number; j: number[] }[] {
      const b = id(key), data = B.b2Body_GetContactData(b, 64) as any[];
      if (!data || !data.length) return NONE;
      let count = 0;
      for (const c of data) {
        const m = c.manifold, aMine = keyOfShape(c.shapeIdA);
        const otherShape = aMine === key ? c.shapeIdB : c.shapeIdA, other = keyOfShape(otherShape);
        if (B.b2Body_GetType(B.b2Shape_GetBody(otherShape)) !== DYNAMIC) continue;
        // The normal points from A to B: the impulse on ours points away from the other.
        let k = 0;
        for (let i = 0; i < m.pointCount; i++) k += m.GetPoint(i).normalImpulse;
        const sign = aMine === key ? -1 : 1;
        if (!k) continue;
        const t = pool[count] ??= { key: 0, j: [0, 0, 0] };
        t.key = other; t.j[0] = m.normal.x * k * -sign; t.j[1] = m.normal.y * k * -sign; t.j[2] = 0;
        touched[count++] = t;
      }
      if (!count) return NONE;
      touched.length = count;
      for (let i = 1; i < count; i++) { const t = touched[i]; let k = i; for (; k > 0 && touched[k - 1].key > t.key; k--) touched[k] = touched[k - 1]; touched[k] = t; }
      return touched;
    },
    contacts(key: number, out: number[]): void {
      out[0] = out[1] = out[2] = 0;
      const data = B.b2Body_GetContactData(id(key), 64) as any[];
      for (const c of data ?? []) {
        const m = c.manifold, aMine = keyOfShape(c.shapeIdA);
        let k = 0;
        for (let i = 0; i < m.pointCount; i++) k += m.GetPoint(i).normalImpulse;
        const sign = aMine === key ? -1 : 1;
        out[0] += m.normal.x * k * sign; out[1] += m.normal.y * k * sign;
      }
    },
    read(key: number, out: Float64Array): void {
      B.b2Body_GetStateInto(id(key), P);
      const h = scratch(), o = P >> 3;
      out[0] = h[o]; out[1] = h[o + 1]; out[2] = zs.get(key) ?? 0;
      out[3] = 0; out[4] = 0; halfTurn(h[o + 2], h[o + 3], out, 5);
      out[7] = h[o + 4]; out[8] = h[o + 5]; out[9] = 0;
      out[10] = 0; out[11] = 0; out[12] = h[o + 6];
    },
    asleep(key: number): boolean { return !B.b2Body_IsAwake(id(key)); },
    hash(): number {
      // Every dynamic body's state as Box2D holds it (32-bit), in the order they were added.
      buf.Update();
      blockPtr = -1;
      const all = blockOf(), mine = new Float32Array(slots.size * STRIDE);
      let n = 0;
      for (const slot of slots.values()) { mine.set(all.subarray(slot * STRIDE, slot * STRIDE + STRIDE), n); n += STRIDE; }
      return fnv(new Uint8Array(mine.buffer));
    },
    save(): { bytes: number; state: unknown } {
      const snapshot: Uint8Array = B.b2World_GetSnapshot(world).slice();
      const raw = (m: Map<number, any>) => new Map([...m].map(([k, v]) => [k, { index1: v.index1, generation: v.generation }]));
      return {
        bytes: snapshot.length,
        state: { snapshot, dt: s.dt, gravity: s.gravity, bodies: raw(bodies), kinds: new Map(kinds), zs: new Map(zs), joints: new Map([...joints].map(([k, j]) => [k, { ...j, id: { index1: j.id.index1, generation: j.id.generation } }])) },
      };
    },
    planarBlock: (): Float32Array => blockOf(),
    slot: (key: number): number => slots.get(key) ?? -1,
    free(): void { buf.delete(); B.b2DestroyWorld(world); },
  } as BackendWorld & { planarBlock(): Float32Array; slot(key: number): number };
}

const backend: Backend = {
  name: 'box2d',
  create(gravity: number[], dt: number): BackendWorld {
    return wrap({ world: makeWorld(gravity), dt, gravity: gravity.slice(), bodies: new Map(), kinds: new Map(), zs: new Map(), slots: new Map(), buf: new B.BodyStateBuffer(64), joints: new Map() });
  },
  restore(state: unknown): BackendWorld {
    const st = state as { snapshot: Uint8Array; dt: number; gravity: number[]; bodies: Map<number, { index1: number; generation: number }>; kinds: Map<number, BodyDesc['kind']>; zs: Map<number, number>; joints: Map<number, Held & { id: { index1: number; generation: number } }> };
    let dynamic = 0;
    for (const k of st.kinds.values()) if (k === 'dynamic') dynamic++;
    const threaded = !!tasks && dynamic >= PAR_MIN, world = makeWorld(st.gravity, threaded);
    B.b2World_RestoreFromSnapshot(world, st.snapshot);
    const w0 = world.index1 - 1;
    const bodies = new Map<number, any>(), slots = new Map<number, number>(), buf = new B.BodyStateBuffer(Math.max(64, st.bodies.size));
    for (const [k, v] of st.bodies) {
      const bid = { index1: v.index1, world0: w0, generation: v.generation };
      bodies.set(k, bid);
      if (st.kinds.get(k) === 'dynamic') slots.set(k, buf.Add(bid));
    }
    const joints = new Map<number, Held>();
    for (const [k, j] of st.joints) joints.set(k, { ...j, id: { index1: j.id.index1, world0: w0, generation: j.id.generation } });
    buf.Update();
    return wrap({ world, dt: st.dt, gravity: st.gravity, threaded, bodies, kinds: new Map(st.kinds), zs: new Map(st.zs), slots, buf, joints });
  },
};
export default backend;
