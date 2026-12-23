// Rapier as Kiln's rigid-body backend. It is the deterministic WebAssembly build, pinned
// to one version: the same steps give the same bits on every machine, which is what lets
// a physics scene keep a state hash. See spikes/RESULTS.md for the test behind that.
//
// The package is the "compat" build (the WebAssembly is inside the module), so the same
// file loads under Node and in a browser. Its types are not used here: the core has no
// dependency to take them from, so Rapier's objects are `any`.
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import type { Backend, BackendWorld, BodyDesc, JointDesc, Lets } from '../../src/physics.ts';

await (RAPIER as any).init();
const R = RAPIER as any;

function fnv(bytes: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

const UNTURNED = { x: 0, y: 0, z: 0, w: 1 }, STILL = { x: 0, y: 0, z: 0 };
// What a read is written into, so that it makes no objects.
const F = new Float32Array(4), N = { x: 0, y: 0, z: 0 };
// Rapier times the stages of a step whether or not its profiler is on: 32 calls to
// `performance.now` a step, each answer a new number on the heap. Nobody reads those times
// (Kiln's profiler keeps its own), so during a step `now` answers 0. The clock gets `now` as
// a property of its own once, holding what it inherits, so that a step swaps a value and
// does not add and remove a property (each time a new store for it). A `now` of someone
// else's is left alone, and so is a clock that cannot take one.
const clock: { now: () => number } | null = typeof performance === 'object' && Object.isExtensible(performance) && !Object.hasOwn(performance, 'now') ? performance : null;
const TIME = clock?.now as () => number, NO_TIME = (): number => 0;
if (clock) Object.defineProperty(clock, 'now', { value: TIME, writable: true, configurable: true, enumerable: false });
// Nothing touching: a list of the same kind as one that holds entries (made with one, then emptied),
// so that code reading either sees one kind of list.
const SEND = new Float32Array(7), NONE: { key: number; j: number[] }[] = [{ key: 0, j: [0, 0, 0] }];
NONE.length = 0;
/** The key of the body that stands for the world in joints; below every entity and tile key. */
const GROUND = Number.MIN_SAFE_INTEGER;
const vec = (v: number[]): { x: number; y: number; z: number } => ({ x: v[0], y: v[1], z: v[2] });
const quat = (q: number[]): { x: number; y: number; z: number; w: number } => ({ x: q[0], y: q[1], z: q[2], w: q[3] });

/** A filter as Rapier writes it: the group a collider is in (16 bits), then those it meets. Two meet when each is in what the other meets. */
const bits = (as: Lets): number => ((1 << (16 + as.group)) | (as.low & 0xffff)) >>> 0;
const meet = (a: number, b: number): boolean => ((a >>> 16) & b & 0xffff) !== 0 && ((b >>> 16) & a & 0xffff) !== 0;

/** A joint in Rapier's world and the keys of the two bodies it holds. */
interface Held { handle: number; a: number; b: number }

/** The colliders of a body: one for its shape, its triangles, or one for each piece of its hull (a piece with no volume is left out). */
function collidersOf(b: BodyDesc): any[] {
  // Met from either side, as drawn: a bowl holds a ball whichever way its triangles were wound.
  if (b.mesh) return [R.ColliderDesc.trimesh(new Float32Array(b.mesh.pts), new Uint32Array(b.mesh.tris), R.TriMeshFlags.FIX_INTERNAL_EDGES_TWO_SIDED)];
  const made = (b.hull ?? []).map((at) => R.ColliderDesc.convexHull(new Float32Array(at))).filter(Boolean);
  return made.length ? made : [colliderOf(b)];
}

function colliderOf(b: BodyDesc): any {
  const [hx, hy, hz] = b.half;
  if (b.shape === 'ball') return R.ColliderDesc.ball(hx);
  // A capsule's height includes its round ends.
  if (b.shape === 'capsule') return R.ColliderDesc.capsule(Math.max(0, hy - hx), hx);
  if (b.shape === 'cylinder') return R.ColliderDesc.cylinder(hy, hx);
  if (b.shape === 'cone') return R.ColliderDesc.cone(hy, hx);
  return R.ColliderDesc.cuboid(hx, hy, hz);
}

/**
 * `handles` maps the caller's keys to Rapier's body handles, in the order bodies were added.
 * `fresh` holds the dynamic bodies added since the last step: Rapier's scene queries only
 * see a body once a step has run, so a cast asks those few one by one.
 */
function wrap(world: any, handles: Map<number, number>, fresh: Set<number>, joints: Map<number, Held>/*surface*/, mixed = false/*/surface*/): BackendWorld {
  // Calls made every tick go to Rapier's own sets with these, made once, so that they make no
  // objects: its friendlier calls make a vector for each value handed over and free it after.
  const raw = world.bodies.raw, gravity = R.VectorOps.intoRaw(world.gravity), A = R.VectorOps.intoRaw(STILL), B = R.VectorOps.intoRaw(STILL);
  const set = (v: any, to: number[]): any => { v.x = to[0]; v.y = to[1]; v.z = to[2]; return v; };
  // For `touching`: the dynamic colliders that touch one of ours and their bodies, and the impulse summed over
  // the contacts with one of them. Lists kept from call to call with a count beside each: a list cut to length 0
  // lets go of its store.
  const others: number[] = [], parents: number[] = [], sum = [0, 0, 0];
  let nOthers = 0;
  const gather = (other: number): void => {
    const parent = world.colliders.get(other).parent();
    if (parent && raw.rbIsDynamic(parent.handle)) { others[nOthers] = other; parents[nOthers++] = parent.handle; }
  };
  // The answer and its entries, written over by each call (the caller reads them before it asks again).
  const touched: { key: number; j: number[] }[] = [], pool: { key: number; j: number[] }[] = [];
  // The step after which each kinematic body was last told that nothing pressed on it while nothing could
  // move. Asking Rapier makes objects however little it says (a number for each collider handle it hands
  // back, the pair, each manifold). While a mover stays where it is and every dynamic body sleeps, as then,
  // nothing has come to touch it and what touched it presses no more than it did: a sleeping body's island
  // is not solved, nor a pair of still colliders looked at again. Only that answer is given again, so it
  // cannot name a body that has gone since.
  const untouched = new Map<number, number>();
  // Where each kinematic body was last sent (x, y, z, then the turn), as Rapier holds it, and whether that left it where it was.
  const sent = new Map<number, Float32Array>(), stayed = new Set<number>();
  let steps = 0;
  // The keys of the dynamic bodies (made again after one is added or removed), and whether all of them slept after a step.
  // Keys, not handles: a handle is a fraction, and one taken out of a list of numbers is a new object each time.
  let dynamic: number[] | null = null, slept = -1, sleeping = false;
  const allAsleep = (): boolean => {
    if (slept === steps) return sleeping;
    if (!dynamic) { dynamic = []; for (const [key, h] of handles) if (key !== GROUND && raw.rbIsDynamic(h)) dynamic.push(key); }
    sleeping = true;
    for (let i = 0; sleeping && i < dynamic.length; i++) sleeping = raw.rbIsSleeping(handles.get(dynamic[i])!);
    slept = steps;
    return sleeping;
  };
  const add = (m: any, flipped: boolean): void => {
    // The normal points from the pair's first collider to its second; `flipped` says ours is the second.
    const n = m.normal(N), sign = flipped ? 1 : -1;
    for (let i = 0; i < m.numContacts(); i++) {
      const k = m.contactImpulse(i) * sign;
      sum[0] += n.x * k; sum[1] += n.y * k; sum[2] += n.z * k;
    }
  };
  const body = (key: number): any => world.getRigidBody(handles.get(key)!);
  const keys = new Map<number, number>();
  for (const [key, handle] of handles) keys.set(handle, key);
  // Bodies have been put somewhere since their colliders were last brought to them.
  let moved = false;
  const settle = (): void => {
    if (moved) world.propagateModifiedBodyPositionsToColliders();
    moved = false;
  };
  // How far a body's shape reaches from its centre, at most.
  const reach = new Map<number, number>();
  const reachOf = (key: number): number => {
    let r = reach.get(key);
    if (r === undefined) {
      const b = body(key);
      r = 0;
      // A body of several pieces reaches as far as the furthest corner of any of them.
      for (let n = 0; n < b.numColliders(); n++) {
        const s = b.collider(n).shape, v = s.vertices;
        let far = v ? 0 : s.halfExtents ? Math.hypot(s.halfExtents.x, s.halfExtents.y, s.halfExtents.z) : s.radius + (s.halfHeight ?? 0);
        if (v) for (let i = 0; i < v.length; i += 3) far = Math.max(far, Math.hypot(v[i], v[i + 1], v[i + 2]));
        r = Math.max(r, far);
      }
      reach.set(key, r);
    }
    return r!;
  };
  // The root of a product is the product of the roots: `mix`. (Only a game with the part `surface` carries it, src/build.ts.)
  /*surface*/
  const rooted = (b: any): void => {
    for (let n = 0; n < b.numColliders(); n++) {
      const c = b.collider(n);
      c.setFriction(Math.sqrt(Math.max(0, c.friction())));
      c.setFrictionCombineRule(R.CoefficientCombineRule.Multiply);
    }
  };
  /*/surface*/
  return {
    /*surface*/
    mix(): void {
      if (mixed) return;
      mixed = true;
      world.forEachRigidBody(rooted);
    },
    /*/surface*/
    addBody(key: number, b: BodyDesc): void {
      const desc = (b.kind === 'dynamic' ? R.RigidBodyDesc.dynamic() : b.kind === 'kinematic' ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.fixed())
        .setTranslation(b.at[0], b.at[1], b.at[2])
        .setRotation({ x: b.rot[0], y: b.rot[1], z: b.rot[2], w: b.rot[3] });
      if (b.kind === 'dynamic') desc.setSoftCcdPrediction(1).setLinvel(b.vel[0], b.vel[1], b.vel[2]).setAngvel({ x: b.spin[0], y: b.spin[1], z: b.spin[2] });
      // Set only when asked for: a body described without them is built exactly as before.
      if (b.damp) desc.setLinearDamping(b.damp);
      if (b.spinDamp) desc.setAngularDamping(b.spinDamp);
      if (b.ccd) desc.setCcdEnabled(true);
      if (b.flat) desc.enabledRotations(false, false, true);
      const made = world.createRigidBody(desc);
      // The bouncier of two touching things decides: `bounce=0.8` then means what it says on any floor.
      for (const shape of collidersOf(b)) world.createCollider(shape.setDensity(b.density).setRestitution(b.bounce).setRestitutionCombineRule(R.CoefficientCombineRule.Max).setFriction(b.friction), made);
      /*surface*/if (mixed) rooted(made);/*/surface*/
      handles.set(key, made.handle);
      keys.set(made.handle, key);
      if (b.kind === 'dynamic') { fresh.add(key); dynamic = null; }
    },
    removeBody(key: number): void {
      const b = body(key);
      if (b) world.removeRigidBody(b);
      keys.delete(handles.get(key)!);
      handles.delete(key);
      fresh.delete(key);
      reach.delete(key);
      sent.delete(key); stayed.delete(key); untouched.delete(key);
      dynamic = null;
      for (const [id, j] of joints) if (j.a === key || j.b === key) joints.delete(id);
    },
    addJoint(key: number, j: JointDesc): void {
      if (j.b === null && !handles.has(GROUND)) handles.set(GROUND, world.createRigidBody(R.RigidBodyDesc.fixed()).handle);
      // The other body is Rapier's first, so that angles, distances and motors read as this one's.
      const a = vec(j.anchorB), b = vec(j.anchorA), along = { x: 1, y: 0, z: 0 };
      const data = j.kind === 'fixed' ? R.JointData.fixed(a, quat(j.frameB), b, quat(j.frameA))
        : j.kind === 'ball' ? R.JointData.spherical(a, b)
        : j.kind === 'hinge' ? R.JointData.revolute(a, b, along)
        : j.kind === 'slider' ? R.JointData.prismatic(a, b, along)
        : j.kind === 'rope' ? R.JointData.rope(j.length, a, b)
        : R.JointData.spring(j.length, j.stiff, j.damp, a, b);
      const made = world.createImpulseJoint(data, body(j.b ?? GROUND), body(j.a), true);
      if (j.kind === 'hinge' || j.kind === 'slider') { made.setFrameX1(quat(j.frameB)); made.setFrameX2(quat(j.frameA)); }
      // Two bodies that are joined overlap as a rule; they do not push each other apart.
      made.setContactsEnabled(false);
      joints.set(key, { handle: made.handle, a: j.a, b: j.b ?? GROUND });
    },
    removeJoint(key: number): void {
      const j = joints.get(key);
      if (!j) return;
      world.removeImpulseJoint(world.getImpulseJoint(j.handle), true);
      joints.delete(key);
    },
    driveJoint(key: number, min: number, max: number, motor: number, power: number): void {
      const held = joints.get(key)!, joint = world.getImpulseJoint(held.handle);
      // Setting limits turns them on; with an empty range there are none, so they are set wide open.
      joint.setLimits(min < max ? min : -1e9, min < max ? max : 1e9);
      joint.configureMotorVelocity(motor, power > 0 ? 1e4 : 0);
      joint.setMotorMaxForce(power > 0 ? power : 0);
      body(held.a).wakeUp();
    },
    groups: 16,
    boxes: true,
    filter(key: number, as: Lets): void {
      const b = handles.has(key) ? body(key) : null;
      if (!b) return;
      for (let n = 0; n < b.numColliders(); n++) {
        const c = b.collider(n);
        world.contactPairsWith(c, (other: any) => { const o = other.parent(); if (o?.isDynamic()) o.wakeUp(); });
        c.setCollisionGroups(bits(as));
      }
      if (b.isDynamic()) b.wakeUp();
    },
    cast(half: number[], at: number[], dir: number[], max: number, as?: Lets): { dist: number; key: number } | null {
      settle();
      const shape = new R.Cuboid(half[0], half[1], half[2]);
      const from = { x: at[0], y: at[1], z: at[2] }, along = { x: dir[0], y: dir[1], z: dir[2] };
      // Not stopping at a penetration: a box that overlaps a body may still move out of it.
      const hit = world.castShape(from, UNTURNED, along, shape, 0, max, false, R.QueryFilterFlags.ONLY_DYNAMIC, as && bits(as));
      let found = hit ? { dist: hit.time_of_impact as number, key: keys.get(hit.collider.parent().handle)! } : null;
      if (!fresh.size) return found;
      // The space the box sweeps through. A fresh body too far from it to touch is not asked:
      // a script that moves every body every tick makes all of them fresh.
      const lo = [0, 0, 0], hi = [0, 0, 0];
      for (let i = 0; i < 3; i++) {
        lo[i] = at[i] - half[i] + Math.min(0, dir[i] * max);
        hi[i] = at[i] + half[i] + Math.max(0, dir[i] * max);
      }
      for (const key of fresh) {
        const b = body(key), c = b.translation();
        const dx = Math.max(lo[0] - c.x, 0, c.x - hi[0]), dy = Math.max(lo[1] - c.y, 0, c.y - hi[1]), dz = Math.max(lo[2] - c.z, 0, c.z - hi[2]);
        // The margin is far above what 32-bit floats lose at these sizes.
        const r = reachOf(key) + 0.01 + (Math.abs(c.x) + Math.abs(c.y) + Math.abs(c.z)) * 1e-5;
        if (dx * dx + dy * dy + dz * dz > r * r) continue;
        if (as && !meet(bits(as), b.collider(0).collisionGroups())) continue;
        for (let n = 0; n < b.numColliders(); n++) {
          const h = b.collider(n).castShape(STILL, shape, from, UNTURNED, along, 0, max, false);
          if (h && (!found || h.time_of_impact < found.dist)) found = { dist: h.time_of_impact, key };
        }
      }
      return found;
    },
    push(key: number, impulse: number[], at?: number[]): void {
      const h = handles.get(key)!;
      set(A, impulse);
      if (at) raw.rbApplyImpulseAtPoint(h, A, set(B, at), true);
      else raw.rbApplyImpulse(h, A, true);
    },
    place(key: number, at: number[] | null, rot: number[] | null, vel: number[] | null, spin: number[] | null): void {
      const h = handles.get(key)!;
      if (at) raw.rbSetTranslation(h, at[0], at[1], at[2], true);
      if (rot) raw.rbSetRotation(h, rot[0], rot[1], rot[2], rot[3], true);
      if (vel) raw.rbSetLinvel(h, set(A, vel), true);
      if (spin) raw.rbSetAngvel(h, set(A, spin), true);
      if (at || rot) {
        // Until the next step the scene queries look for the body where it was. Moving its
        // collider (before the next cast, once for all that moved) and asking it directly,
        // as for a new body, makes a cast see it here.
        moved = true;
        fresh.add(key);
      }
    },
    mass(key: number): number { return raw.rbMass(handles.get(key)!); },
    hold(key: number): void { if (sent.has(key)) stayed.add(key); },
    moveKinematic(key: number, at: number[], put?: boolean, rot?: number[]): void {
      const h = handles.get(key)!;
      // Written into 32-bit floats first, as Rapier keeps them, then compared.
      SEND[0] = at[0]; SEND[1] = at[1]; SEND[2] = at[2];
      SEND[3] = rot ? rot[0] : 0; SEND[4] = rot ? rot[1] : 0; SEND[5] = rot ? rot[2] : 0; SEND[6] = rot ? rot[3] : 1;
      let had = sent.get(key), same = !put && !!had;
      for (let i = 0; same && i < 7; i++) same = had![i] === SEND[i];
      // Sent where it already is, it is not sent at all: Rapier keeps aiming a kinematic body at the last place it was sent.
      if (same) { stayed.add(key); return; }
      stayed.delete(key);
      if (!had) sent.set(key, had = new Float32Array(7));
      had.set(SEND);
      if (put) raw.rbSetTranslation(h, at[0], at[1], at[2], true);
      else raw.rbSetNextKinematicTranslation(h, at[0], at[1], at[2]);
      if (rot) raw.rbSetNextKinematicRotation(h, rot[0], rot[1], rot[2], rot[3]);
    },
    step(): void {
      // `world.step()` without what it does around the step: it would make a gravity vector
      // for each step and walk every body, collider and joint for those the engine made or
      // removed on its own (the pieces soft bodies tear off). Kiln makes no soft bodies.
      if (clock) clock.now = NO_TIME;
      try {
        world.physicsPipeline.raw.step(gravity, world.integrationParameters.raw, world.islands.raw, world.broadPhase.raw, world.narrowPhase.raw,
          world.bodies.raw, world.colliders.raw, world.softBodies.raw, world.impulseJoints.raw, world.multibodyJoints.raw, world.ccdSolver.raw);
      } finally {
        if (clock) clock.now = TIME;
      }
      // `clear` makes a new table even for an empty set.
      if (fresh.size) fresh.clear();
      steps++;
      moved = false;
    },
    touching(key: number): { key: number; j: number[] }[] {
      const h = handles.get(key)!, quiet = stayed.has(key) && allAsleep();
      if (quiet && untouched.get(key) === steps - 1) { untouched.set(key, steps); return NONE; }
      const list = touched;
      let count = 0;
      // A body of several pieces: what touches any of them, one entry for each other collider.
      for (let n = 0, pieces = raw.rbNumColliders(h); n < pieces; n++) {
        const mine = raw.rbCollider(h, n);
        nOthers = 0;
        world.narrowPhase.raw.contact_pairs_with(mine, gather);
        for (let o = 0; o < nOthers; o++) {
          sum[0] = sum[1] = sum[2] = 0;
          world.narrowPhase.contactPair(mine, others[o], world.bodies, add);
          if (sum[0] === 0 && sum[1] === 0 && sum[2] === 0) continue;
          const t = pool[count] ??= { key: 0, j: [0, 0, 0] };
          t.key = keys.get(parents[o])!;
          t.j[0] = sum[0]; t.j[1] = sum[1]; t.j[2] = sum[2];
          list[count++] = t;
        }
      }
      if (!count) {
        if (quiet) untouched.set(key, steps);
        return NONE;
      }
      if (list.length !== count) list.length = count;
      // Lowest key first, sorted by hand: `sort` copies the list to sort it.
      for (let i = 1; i < count; i++) {
        const t = list[i];
        let k = i;
        for (; k > 0 && list[k - 1].key > t.key; k--) list[k] = list[k - 1];
        list[k] = t;
      }
      return list;
    },
    contacts(key: number, out: number[]): void {
      const h = handles.get(key)!;
      out[0] = out[1] = out[2] = 0;
      for (let n = 0, pieces = raw.rbNumColliders(h); n < pieces; n++) {
        const mine = raw.rbCollider(h, n);
        // Every collider that touches it, of any body (a floor too), in the order Rapier keeps them.
        const all: number[] = [];
        world.narrowPhase.raw.contact_pairs_with(mine, (other: number) => { all.push(other); });
        for (const other of all) {
          sum[0] = sum[1] = sum[2] = 0;
          world.narrowPhase.contactPair(mine, other, world.bodies, add);
          out[0] += sum[0]; out[1] += sum[1]; out[2] += sum[2];
        }
      }
    },
    read(key: number, out: Float64Array): void {
      // Straight from Rapier's set into a buffer of ours: its body calls copy each into a new object or one passed in.
      const h = handles.get(key)!;
      raw.rbTranslation(h, F); out[0] = F[0]; out[1] = F[1]; out[2] = F[2];
      raw.rbRotation(h, F); out[3] = F[0]; out[4] = F[1]; out[5] = F[2]; out[6] = F[3];
      raw.rbLinvel(h, F); out[7] = F[0]; out[8] = F[1]; out[9] = F[2];
      raw.rbAngvel(h, F); out[10] = F[0]; out[11] = F[1]; out[12] = F[2];
    },
    asleep(key: number): boolean { return raw.rbIsSleeping(handles.get(key)!); },
    hash(): number {
      // The 32-bit values the engine holds, for every dynamic body in the order they were added.
      const values: number[] = [];
      for (const handle of handles.values()) {
        const b = world.getRigidBody(handle);
        if (!b.isDynamic()) continue;
        const p = b.translation(), r = b.rotation(), v = b.linvel(), w = b.angvel();
        values.push(p.x, p.y, p.z, r.x, r.y, r.z, r.w, v.x, v.y, v.z, w.x, w.y, w.z);
      }
      return fnv(new Uint8Array(new Float32Array(values).buffer));
    },
    save(): { bytes: number; state: unknown } {
      settle();
      const snapshot: Uint8Array = world.takeSnapshot();
      return { bytes: snapshot.length, state: { snapshot, handles: new Map(handles), fresh: new Set(fresh), joints: new Map(joints)/*surface*/, mixed/*/surface*/ } };
    },
    free(): void { gravity.free(); A.free(); B.free(); world.free(); },
  };
}

const backend: Backend = {
  name: 'rapier',
  create(gravity: number[], dt: number, substeps = 4): BackendWorld {
    const world = new R.World({ x: gravity[0], y: gravity[1], z: gravity[2] });
    world.timestep = dt;
    // Rapier's own are 4 and 30 Hz: more sub-steps hold a stiffer contact, and it is the stiffness a stack stands by, not the count.
    if (substeps !== 4) { world.integrationParameters.numSolverIterations = substeps; world.integrationParameters.contact_natural_frequency = 7.5 * substeps; }
    return wrap(world, new Map(), new Set(), new Map());
  },
  restore(state: unknown): BackendWorld {
    const { snapshot, handles, fresh, joints/*surface*/, mixed/*/surface*/ } = state as { snapshot: Uint8Array; handles: Map<number, number>; fresh: Set<number>; joints: Map<number, Held>; mixed: boolean };
    return wrap(R.World.restoreSnapshot(snapshot), new Map(handles), new Set(fresh), new Map(joints)/*surface*/, mixed/*/surface*/);
  },
};
export default backend;
