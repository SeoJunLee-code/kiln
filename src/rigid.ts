// The work behind physics.ts: keeps the scene's entities and the backend's
// bodies and joints in step. Loaded with the first backend, so a game without rigid bodies
// does not carry it. This is the one place in the simulation where floats appear.
import { ONE, sinCos24 } from './fx.ts';
import type { Backend, BackendWorld, BodyDesc, JointDesc, Lets, Link } from './physics.ts';
/*play*/import { watch } from './physics.ts';/*/play*/
import { ask, find, round } from './sim.ts';
import { KilnFail, flatScene } from './scene.ts';
import { changes } from './store.ts';
/*play*/import { probe } from './sim.ts';/*/play*/
/*pass*/import { refsOf } from './sim.ts';/*/pass*/
import type { Comp, World } from './world.ts';

/** How many worlds each backend holds, by its name (it may be loaded twice at once, and counted twice then). */
const live: Record<string, number> = {};
/** A backend (src/physics.ts `loadBackend`), counting its worlds: past the `most` it holds it says so. */
export function counted(b: Backend): Backend {
  live[b.name] ??= 0;
  const open = (make: () => BackendWorld): BackendWorld => {
    if (live[b.name] >= (b.most ?? Infinity)) throw new KilnFail([{ code: 'K144', file: 'scene', line: 0, msg: `physics=${b.name} holds ${b.most} worlds at once, and this is one more`/*play*/, hint: 'free each world you are done with: freeLink(world) of src/physics.ts'/*/play*/ }]);
    const w = make(), free = w.free;
    let here = true;
    live[b.name]++;
    w.free = (): void => { if (!here) return; here = false; live[b.name]--; /*play*/watch.freed?.(w); /*/play*/free.call(w); };
    /*play*/watch.made?.(w);/*/play*/
    return w;
  };
  return { ...b, create: (gravity, dt, substeps) => open(() => b.create(gravity, dt, substeps)), restore: (state) => open(() => b.restore(state)) };
}

const num = (c: Comp | undefined, f: string): number => ((c?.[f] as number | undefined) ?? 0) / ONE;
/** Float to fixed-point, kept inside what fixed-point can hold. */
const toFx = (x: number): number => Math.max(-2147483647, Math.min(2147483647, Math.round(x * ONE))) | 0;
const DEG = Math.PI / 180;
// `toFx(a[k])` and `toFx(a[k] / DEG)`, and `num(c, f)` written into `a[k]`: no float is handed to a call or
// returned from one. Code the engine has not optimized fully (a function called once a tick, for long) puts
// every such float in an object of its own.
// Kept inside what fixed-point holds as `toFx` keeps it (NaN comes out 0 both ways), by comparing: Math.max and Math.min are calls too.
const fxAt = (a: Float64Array, k: number): number => {
  const x = Math.round(a[k] * ONE);
  return (x > 2147483647 ? 2147483647 : x < -2147483647 ? -2147483647 : x) | 0;
};
const fxDegAt = (a: Float64Array, k: number): number => {
  const x = Math.round((a[k] / DEG) * ONE);
  return (x > 2147483647 ? 2147483647 : x < -2147483647 ? -2147483647 : x) | 0;
};
const numTo = (a: number[], k: number, c: Comp | undefined, f: string): void => { a[k] = ((c?.[f] as number | undefined) ?? 0) / ONE; };
/** A read of the backend in fixed-point, as the components hold it: centre, turn, velocity, then spin in degrees. */
function fixedOf(out: Float64Array, to: Int32Array): Int32Array {
  for (let k = 0; k < 10; k++) to[k] = fxAt(out, k);
  for (let k = 10; k < 13; k++) to[k] = fxDegAt(out, k);
  return to;
}
// Asked every tick, so each answer is kept until somebody gains or loses a component (`find`).
// A loop here may give or take one while it reads its list (a new body's vel and quat, an
// impulse once spent): the list in hand stays as it was until the same question is asked again.
const JOINTS = ask('joint'), BOXES = ask('pos', 'box'), MAPS = ask('tiles', 'pos'), FORCES = ask('force'), DRIVES = ask('drive'), EYES = ask('eye'), IMPULSES = ask('impulse');

const SC: [number, number] = [0, 0];
const put4 = (to: number[], x: number, y: number, z: number, w: number): number[] => { to[0] = x; to[1] = y; to[2] = z; to[3] = w; return to; };

/** The turn of a wall that stands turned: its `quat`, or its `rot` about one axis (as the 3D view draws it). Written into `to`, else a new list. */
function turnOf(w: World, id: number, to: number[] = [0, 0, 0, 1]): number[] {
  const q = w.get(id, 'quat'), r = w.get(id, 'rot');
  if (q) {
    const x = num(q, 'x'), y = num(q, 'y'), z = num(q, 'z'), w4 = num(q, 'w');
    // x * x and Math.sqrt, not ** or hypot: they round the same way in every JS engine.
    const n = Math.sqrt(x * x + y * y + z * z + w4 * w4);
    return n > 0 ? put4(to, x / n, y / n, z / n, w4 / n) : put4(to, 0, 0, 0, 1);
  }
  if (!r || !r.angle) return put4(to, 0, 0, 0, 1);
  // Half the angle from the integer table, so every machine builds the same collider.
  // A turn back is the turn there with its sine turned round: the table's own answers for the two differ by a hair, and a scene and
  // its mirror image then came apart.
  const back = (r.angle as number) < 0, [s, c] = sinCos24(Math.abs(r.angle as number) >> 1, SC);
  const sin = (back ? -s : s) / 16777216;
  return put4(to, r.axis === 'x' ? sin : 0, r.axis === 'y' ? sin : 0, r.axis === 'z' ? sin : 0, c / 16777216);
}

/**
 * The `quat` of a rigid body that has none yet (new, or put back as the scene began): turned and spinning as its `rot`
 * says, else unturned and at rest. In a 2D scene the only turn is the one about z. Every backend starts it from this.
 */
function startQuat(w: World, id: number): Record<string, number> {
  const r = w.get(id, 'rot'), link = w.link as Link, q = { x: 0, y: 0, z: 0, w: ONE, sx: 0, sy: 0, sz: 0 };
  if (!r || ((link.flat || link.world.planar) && r.axis !== 'z')) return q;
  const [x, y, z, c] = turnOf(w, id), n = r.spin as number;
  q.x = toFx(x); q.y = toFx(y); q.z = toFx(z); q.w = toFx(c);
  if (r.axis === 'x') q.sx = n; else if (r.axis === 'y') q.sy = n; else q.sz = n;
  return q;
}

/** Whether the core itself meets the solid `id` as it stands turned (`poly turned`): a crate that is pushed too. */
const turns = (w: World, id: number): boolean => w.get(id, 'poly')?.pts === 'turned' && w.has(id, 'solid');

/** Whether such a solid goes on turning: the backend then has to turn it every tick, as the core does. */
function spins(w: World, id: number): boolean {
  if (!turns(w, id)) return false;
  const q = w.get(id, 'quat');
  return !!(q ? q.sx || q.sy || q.sz : w.get(id, 'rot')?.spin);
}

/**
 * Hooks for parts. `of`: the shape of a body from its model (`rigid hull`, `rigid mesh`), set by src/shapes.ts,
 * the part a build ships only with a scene that has such a body (`models` loads it). `at`: called with the world
 * and its link before each tick's bodies are brought in line, set by src/flat.ts, the part that keeps the bodies of
 * a 2D scene on the x/y plane (a build ships it only with a 2D scene that has physics).
 */
export const shaped: {
  of?: (w: World, id: number, half: number[]) => { pts: number[]; tris: Uint32Array } | undefined;
  at?: (w: World, link: Link) => void;
} = {};

/**
 * Read the models a scene's rigid bodies take their shape from (for loadBackend), beside the scene
 * `file`; `read` is given each name as the scene writes it, and by default reads from disk. In the
 * player they are read from its game/ folder (web/player.ts, src/serve.ts), and so is the scene when only its
 * name is handed over.
 */
export async function models(file: string, text?: string, read?: (path: string) => Promise<Uint8Array>): Promise<void> {
  if (!read && typeof document === 'object') {
    const at = new URL(file, new URL('game/', location.href)), get = async (url: URL): Promise<Response> => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${r.status}`);
      return r;
    };
    if (!text) try { text = await (await get(at)).text(); } catch { return; }
    read = async (path) => new Uint8Array(await (await get(new URL(path, at))).arrayBuffer());
  }
  // The part that reads them only for a scene that has such a body: a build ships it only then.
  if (text && /^\s+rigid\s+(shape=)?(hull|mesh)(\s|$)/m.test(text)) await (await import('./shapes.ts')).loadShapes(text, file, read);
  // The part for 2D for a scene with nothing that has `eye`; in node always, so that every way of running a scene runs it alike.
  /*play*/await import('./flat.ts');/*/play*/
  if (text && !/^\s+eye\b/m.test(text)) await import('./flat.ts');
}

function describe(w: World, id: number, kind: BodyDesc['kind']): BodyDesc {
  const p = w.get(id, 'pos')!, b = w.get(id, 'box')!, r = w.get(id, 'rigid'), q = w.get(id, 'quat'), v = w.get(id, 'vel');
  const half = [num(b, 'w') / 2, num(b, 'h') / 2, num(b, 'd') / 2];
  // A body shaped by its model: its triangles where it stands still, else the hull of its corners.
  const model = shaped.of?.(w, id, half);
  if (model && kind === 'fixed') return {
    mesh: model, kind, shape: 'mesh', half, at: [num(p, 'x') + half[0], num(p, 'y') + half[1], num(p, 'z') + half[2]],
    rot: turnOf(w, id), vel: [0, 0, 0], spin: [0, 0, 0], density: 1, bounce: r ? num(r, 'bounce') : 0, friction: r ? num(r, 'friction') : 0.5,
  };
  // A `poly` is that polygon through the depth of the box, for a rigid body and for a solid a
  // rigid body meets: a prism for each of its convex pieces, corners from the middle of the box.
  const pl = w.get(id, 'poly');
  const hull = model ? [model.pts] : pl && round.parts?.(pl.pts as string).filter((c) => c.length > 5).map((c) => {
    const at: number[] = [];
    for (const z of [-half[2], half[2]]) for (let i = 0; i < c.length; i += 2) at.push(c[i] / (2 * ONE) - half[0], c[i + 1] / (2 * ONE) - half[1], z);
    return at;
  });
  // A wall that never moves may stand turned (a ramp). What the fixed-point core moves may not;
  // a polygon written by its corners turns with its `rot` about z, as the core turns it (2026-12-16).
  if (kind === 'fixed') return {
    ...(hull && hull.length ? { hull } : {}),
    kind, shape: 'box', half, at: [num(p, 'x') + half[0], num(p, 'y') + half[1], num(p, 'z') + half[2]],
    rot: hull && hull.length && (w.has(id, 'quat') || w.get(id, 'rot')?.axis !== 'z') ? [0, 0, 0, 1] : turnOf(w, id), vel: [0, 0, 0], spin: [0, 0, 0], density: 1, bounce: 0, friction: 0.5,
  };
  return {
    ...(hull && hull.length ? { hull } : {}),
    kind, shape: (r?.shape as string | undefined) ?? 'box', half,
    at: [num(p, 'x') + half[0], num(p, 'y') + half[1], num(p, 'z') + half[2]],
    // A rigid body's turn counts, and that of a solid with `poly turned` that moves or goes on
    // turning: for everything else collision ignores rotation, here too.
    rot: kind === 'dynamic' && q ? [num(q, 'x'), num(q, 'y'), num(q, 'z'), num(q, 'w')] : kind === 'kinematic' && turns(w, id) ? turnOf(w, id) : [0, 0, 0, 1],
    vel: kind === 'dynamic' ? [num(v, 'x'), num(v, 'y'), num(v, 'z')] : [0, 0, 0],
    spin: kind === 'dynamic' ? [num(q, 'sx') * DEG, num(q, 'sy') * DEG, num(q, 'sz') * DEG] : [0, 0, 0],
    density: r ? num(r, 'density') : 1, bounce: r ? num(r, 'bounce') : 0, friction: r ? num(r, 'friction') : 0.5,
    damp: num(r, 'damp'), spinDamp: num(r, 'spin'), ccd: !!r?.ccd, walker: kind === 'kinematic' && w.has(id, 'body'),
  };
}

/** The turn that takes the x axis to the x, y or z axis. */
const FRAMES: Record<string, number[]> = { x: [0, 0, 0, 1], y: [0, 0, Math.SQRT1_2, Math.SQRT1_2], z: [0, -Math.SQRT1_2, 0, Math.SQRT1_2] };
/** Quaternion product a b. */
const mul = (a: number[], b: number[]): number[] => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const inverse = (q: number[]): number[] => [-q[0], -q[1], -q[2], q[3]];
/** A world-space offset in the space of a body turned by `q`. */
const local = (q: number[], v: number[]): number[] => mul(mul(inverse(q), [v[0], v[1], v[2], 0]), q).slice(0, 3);

/**
 * A spring written without stiff= has this much stiffness (and, without damp= too, this much damping) for each unit of mass of the
 * heavier of the two bodies: guide joints' own example at a mass of 1. By the mass, so that a feather and a safe hang and swing alike;
 * by the heavier, so that whichever hangs on the other sinks no further than on the world: by what the two are against each other, as it
 * was first, a crate of 20 on a held ring of 1 sank 18. (With 0 it did nothing on Box2D and Box3D, and was a rod on Rapier.)
 */
const SPRING = 40, SPRING_DAMP = 2;

/** Where a joint's two ends are, in each body's own space, from where the bodies are now. (`link`: for a spring, which may go by their masses.) */
export function jointDesc(w: World, id: number, to: number | null, link?: Link): JointDesc {
  const j = w.get(id, 'joint')!, kind = j.kind as string;
  const pose = (e: number): { at: number[]; rot: number[] } => {
    const d = describe(w, e, kindOf(w, e) === 'dynamic' ? 'dynamic' : 'fixed');
    const [qx, qy, qz, qw] = d.rot, n = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw) || 1;
    return { at: d.at, rot: d.rot.map((x) => x / n) };
  };
  const a = pose(id), b = to === null ? { at: [0, 0, 0], rot: [0, 0, 0, 1] } : pose(to);
  const offset = [num(j, 'x'), num(j, 'y'), num(j, 'z')];
  // A rope or a spring runs from this centre to the other end; everything else holds at one point.
  const tied = kind === 'rope' || kind === 'spring';
  const endA = tied ? a.at : a.at.map((x, i) => x + offset[i]);
  const endB = tied ? (to === null ? a.at : b.at).map((x, i) => x + offset[i]) : endA;
  const axis = kind === 'fixed' ? [0, 0, 0, 1] : FRAMES[j.axis as string];
  const dx = endA[0] - endB[0], dy = endA[1] - endB[1], dz = endA[2] - endB[2];
  // Left out, `stiff` goes by the heavier body.
  const bare = link !== undefined && kind === 'spring' && !j.stiff, m = bare ? link.world.mass(id) || 1 : 0;
  const other = bare && to !== null && link.kinds.get(to) === 'dynamic' ? link.world.mass(to) || 1 : 0, most = Math.max(m, other);
  return {
    kind, a: id, b: to,
    anchorA: local(a.rot, endA.map((x, i) => x - a.at[i])),
    anchorB: local(b.rot, endB.map((x, i) => x - b.at[i])),
    frameA: mul(inverse(a.rot), axis), frameB: mul(inverse(b.rot), axis),
    // Math.sqrt, not hypot: it rounds the same way everywhere.
    length: num(j, 'length') || Math.sqrt(dx * dx + dy * dy + dz * dz),
    stiff: bare ? SPRING * most : num(j, 'stiff'), damp: num(j, 'damp') || SPRING_DAMP * most,
  };
}

// What a joint is made from (a change needs a new one) and how it is driven (a change does not), and whether a joint still says what a tie was made from.
const MADE = ['kind', 'to', 'x', 'y', 'z', 'axis', 'length', 'stiff', 'damp'], DRIVE = ['min', 'max', 'motor', 'power'];
function same(had: unknown[], j: Comp, fields: string[]): boolean {
  for (let i = 0; i < fields.length; i++) if (had[i] !== j[fields[i]]) return false;
  return true;
}

/** Make the backend's joints say what the components say. */
function jointSync(w: World, link: Link): void {
  const { world, kinds, joints } = link;
  for (let n = 0, ids = tiedOf(link); n < ids.length; n++) {
    const id = ids[n];
    if (w.names[id] != null && w.has(id, 'joint')) continue;
    world.removeJoint(id);
    joints.delete(id);
    link.tied = undefined;
  }
  for (let n = 0, ids = find(w, JOINTS); n < ids.length; n++) {
    const id = ids[n], j = w.get(id, 'joint')!;
    const to = j.to === 'world' ? null : w.ids.get(j.to as string);
    let tie = joints.get(id);
    if (tie && (!same(tie.made, j, MADE) || tie.to !== to)) { world.removeJoint(id); joints.delete(id); tie = undefined; link.tied = undefined; }
    if (kinds.get(id) !== 'dynamic' || to === undefined || (to !== null && (to === id || !kinds.has(to)))) continue;
    /*surface*/if (tie?.lost) { world.addJoint(id, tie.desc!); joints.set(id, tie = { made: tie.made, drive: [0, 0, 0, 0], to, desc: tie.desc }); }/*/surface*/
    if (!tie) {
      const desc = jointDesc(w, id, to, link);
      world.addJoint(id, desc);
      joints.set(id, tie = { made: MADE.map((k) => j[k]), drive: [0, 0, 0, 0], to/*surface*/, desc/*/surface*/ });
      link.tied = undefined;
    }
    if (!same(tie.drive, j, DRIVE) && (j.kind === 'hinge' || j.kind === 'slider')) {
      const k = j.kind === 'hinge' ? DEG : 1;
      world.driveJoint(id, num(j, 'min') * k, num(j, 'max') * k, num(j, 'motor') * k, num(j, 'power'));
      // A new tie, not this one changed: a saved link holds the ties it had.
      joints.set(id, { made: tie.made, drive: DRIVE.map((k) => j[k]), to/*surface*/, desc: tie.desc/*/surface*/ });
    }
  }
}

/** Which kind of body an entity is, if any. */
function kindOf(w: World, id: number): BodyDesc['kind'] | null {
  // A body of triangles has no inside to weigh: it stands still, as a floor or a bowl does.
  if (w.has(id, 'rigid')) return w.get(id, 'rigid')!.shape === 'mesh' ? 'fixed' : 'dynamic';
  // Whatever the fixed-point core moves is a body the backend cannot move; walls just stand.
  if (w.has(id, 'vel') || w.has(id, 'push') || (w.has(id, 'parent') && w.has(id, 'solid'))) return 'kinematic';
  if (!w.has(id, 'solid')) return null;
  // A wall the core sees turning is turned here every tick, like one that moves.
  return spins(w, id) ? 'kinematic' : 'fixed';
}

const out = new Float64Array(13), scratch = new Float64Array(13), scratchFx = new Int32Array(13);
/** The keys of `kinds` and of `joints`, made again only after one of them changed. */
const orderOf = (link: Link): number[] => link.order ??= [...link.kinds.keys()];
const tiedOf = (link: Link): number[] => link.tied ??= [...link.joints.keys()];
/** The kinematic bodies' keys in order (a tick walks only those, not every body), made again with `order`. */
function movingOf(link: Link): number[] {
  const order = orderOf(link);
  if (link.movingFor !== order) makeMoving(link, order);
  return link.moving!;
}
// Apart from `movingOf`: a function made inside it that used `link` would make every call keep `link` in an object of its own.
function makeMoving(link: Link, order: number[]): void {
  const moving: number[] = [];
  for (let i = 0; i < order.length; i++) if (link.kinds.get(order[i]) === 'kinematic') moving.push(order[i]);
  link.moving = moving;
  link.movingFor = order;
}
// What is handed to the backend each tick is written into these: it reads them at once and keeps nothing.
const HALF = [0, 0, 0], WIDE = [0, 0, 0], AT = [0, 0, 0], DIR = [0, 0, 0], VEC = [0, 0, 0], SPOT = [0, 0, 0], TURN = [0, 0, 0, 1];

/**
 * Bring the backend's bodies in line with the scene's entities: called by `step` before the
 * fixed-point movers move, so that they can ask where the rigid bodies are.
 */
export function sync(w: World, backend: Backend | null): void {
  let link = w.link as Link | undefined;
  if (!link) {
    w.link = link = { world: backend!.create([w.gx / ONE, w.gy / ONE, w.gz / ONE], 1 / w.hz, w.substeps), kinds: new Map(), maps: new Map(), joints: new Map(), seen: new Map(), fixed: new Map(), still: new Set(), fresh: new Set(), placed: new Map(), held: new Map(), order: undefined, tied: undefined/*pass*/, pass: undefined/*/pass*/ };
  }
  shaped.at?.(w, link);
  // A 2D backend runs only a 2D scene (src/flat.ts decides which is which: nothing with `eye`, nothing off z = 0). Also
  // in a built page: Box2D is chosen from the scene's text, and a pre script can make it 3D before the first tick; the page
  // then stops as run and test do, instead of stepping a 3D scene on the plane.
  // Asked of the world itself when src/flat.ts did not run (a page that left it out): the answer does not depend on parts.
  if (link.world.planar && !(link.flat ?? flatScene(w))) {
    throw new KilnFail([{ code: 'K104', file: 'scene', line: 0, msg: `physics=${w.physics} is 2D only, and this scene is 3D by its first tick (it has an eye, gravity along z, or something placed off z = 0, maybe by a script)`, hint: 'name no backend (a 3D scene runs on Box3D) or write physics=box3d or physics=rapier on the world line' }]);
  }
  const { world, kinds, maps, joints, seen, fixed, still, placed, held } = link;

  /*surface*/if (w.comps.get('surface')?.size) world.mix?.();/*/surface*/

  // Bodies follow entities: gone or changed ones leave, new ones enter, always in id order. Only when something
  // could have changed which entity is which kind of body since the last time (`rescan`).
  const scan = scanning = rescan(w, link);
  if (scan) for (let n = 0, ids = orderOf(link); n < ids.length; n++) {
    const id = ids[n], kind = kinds.get(id);
    if (w.names[id] == null || !w.has(id, 'pos') || !w.has(id, 'box') || kindOf(w, id) !== kind/*surface*/ || (link.skins?.get(id) ?? '') !== skin(w, id)/*/surface*/) {
      world.removeBody(id); kinds.delete(id); seen.delete(id); fixed.delete(id); still.delete(id); link.fresh.delete(id); placed.delete(id); held.delete(id);/*pass*/ link.pass?.of.delete(id);/*/pass*//*surface*/ link.skins?.delete(id);/*pass*/ if (link.pass) link.pass.stamp = [];/*/pass*//*/surface*/
      /*surface*/const again = w.names[id] != null && w.has(id, 'pos') && w.has(id, 'box') && kindOf(w, id) === kind;/*/surface*/
      link.order = undefined;
      // The backend let go of the joints that held it.
      for (const [owner, tie] of joints) if (owner === id || tie.to === id) {
        // Made anew for its surface alone, the body is where it was: its joints are made as they were, not from where things are now.
        /*surface*/if (again) { joints.set(owner, { ...tie, lost: true }); continue; }/*/surface*/
        joints.delete(owner); link.tied = undefined;
      }
    }
  }
  // A rigid body's components mirror the backend. Where one no longer says what the backend
  // says, something (a script, usually) wrote to it since the last step, and the body follows:
  // that is how a body is put somewhere or given a speed. Parts nobody wrote keep their exact value.
  /*play*/if (probe.check) checkSeen(w, link);/*/play*/
  // (The mark `block`: only a build with a backend that has such a block carries its mirror, src/build.ts.)
  /*block*/if (world.planarBlock) syncPlane(w, link);
  else if (world.spaceFixed) syncSpace(w, link);
  else/*/block*/ syncBodies(w, link);
  if (scan) for (let n = 0, ids = find(w, BOXES); n < ids.length; n++) {
    const id = ids[n], kind = kindOf(w, id);
    if (!kind || kinds.has(id)) continue;
    if (kind === 'dynamic') {
      // A rigid body's motion is mirrored into these, so they have to exist.
      if (!w.has(id, 'vel')) w.add(id, 'vel', { x: 0, y: 0, z: 0 });
      if (!w.has(id, 'quat')) w.add(id, 'quat', startQuat(w, id));
    }
    world.addBody(id, /*surface*/worn(w, link, id, /*/surface*/describe(w, id, kind)/*surface*/)/*/surface*/);
    kinds.set(id, kind);
    if (kind === 'dynamic') link.fresh.add(id);
    link.order = undefined;
  }
  if (scan && maps.size) for (const [m, laid] of maps) if (w.names[m] == null || !w.has(m, 'tiles') || !w.has(m, 'pos')) {
    for (const n of laid.ids) world.removeBody(tileKey(m, n));
    maps.delete(m);/*pass*/ link.pass?.of.delete(m);/*/pass*/
  }
  for (let n = 0, ids = find(w, MAPS); n < ids.length; n++) if (!laidAs(w, ids[n], maps.get(ids[n]))) lay(w, link, ids[n]);
  /*pass*/if (link.pass || w.comps.get('pass')?.size) passSync(w, link);/*/pass*/
  // A joint's ends and its values are looked over again only when the bodies were, or something wrote to a joint.
  const written = w.comps.get('joint')?.writes ?? -1;
  if (scan || link.jointed !== written) {
    jointSync(w, link);
    link.breaks = breakable(w, link);
    link.jointed = written;
  }
  link.scanned = stampOf(w, link.scanned ?? []);
}

/**
 * What says whether an entity is a body, and which kind (`kindOf`): who has which component, in this world
 * (its version) and in any (src/store.ts `changes`), and what scripts wrote to the components whose values
 * count (a rigid body's shape; a solid's polygon, turn, spin and surface). The engine's own loops write none of those.
 */
const KINDS = ['rigid', 'poly', 'quat', 'rot'/*surface*/, 'surface'/*/surface*/];
function stampOf(w: World, to: number[]): number[] {
  to[0] = w.version; to[1] = changes.n;
  for (let i = 0; i < KINDS.length; i++) to[i + 2] = w.comps.get(KINDS[i])?.writes ?? -1;
  return to;
}
const NOW: number[] = [];
/** What `rescan` said at the top of this tick's `sync`. */
let scanning = true;
/** Whether the bodies have to be looked over again: something that says which entity is which body changed since the last tick. */
function rescan(w: World, link: Link): boolean {
  const had = link.scanned;
  if (!had /*play*/|| probe.scan/*/play*/) return true;
  stampOf(w, NOW);
  for (let i = 0; i < NOW.length; i++) if (NOW[i] !== had[i]) return true;
  return false;
}

/**
 * A 3D backend's bodies: one whose components no longer say what the backend says (a script wrote to them
 * since the last step) is put where they say. A function of its own: kept small, it is optimized soon.
 */
function syncBodies(w: World, link: Link): void {
  const { world, kinds, fixed } = link;
  for (let n = 0, ids = orderOf(link); n < ids.length; n++) {
    const id = ids[n];
    if (kinds.get(id) !== 'dynamic') continue;
    // Nothing has touched the backend since the last step wrote the mirror, so what it read then still holds;
    // compared in fixed-point, as it was written into the components then.
    let fx = fixed.get(id);
    if (!fx) { world.read(id, scratch); fx = fixedOf(scratch, scratchFx); }
    // Put back as the scene began (reset:), a body may have lost the mirrors it gained while running: it is at rest, unturned.
    if (!w.has(id, 'vel')) w.add(id, 'vel', { x: 0, y: 0, z: 0 });
    if (!w.has(id, 'quat')) w.add(id, 'quat', startQuat(w, id));
    const p = w.get(id, 'pos')!, b = w.get(id, 'box')!, q = w.get(id, 'quat'), v = w.get(id, 'vel');
    const hw = (b.w as number) >> 1, hh = (b.h as number) >> 1, hd = (b.d as number) >> 1;
    const at = p.x !== ((fx[0] - hw) | 0) || p.y !== ((fx[1] - hh) | 0) || p.z !== ((fx[2] - hd) | 0)
      ? [((p.x as number) + hw) / ONE, ((p.y as number) + hh) / ONE, ((p.z as number) + hd) / ONE] : null;
    let rot: number[] | null = null, spin: number[] | null = null;
    if (q) {
      if (q.x !== fx[3] || q.y !== fx[4] || q.z !== fx[5] || q.w !== fx[6]) {
        const qx = num(q, 'x'), qy = num(q, 'y'), qz = num(q, 'z'), qw = num(q, 'w');
        const n = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw);
        // A quaternion of length 0 is no direction at all: the body keeps the turn it has.
        if (n > 0) rot = [qx / n, qy / n, qz / n, qw / n];
      }
      if (q.sx !== fx[10] || q.sy !== fx[11] || q.sz !== fx[12]) spin = [num(q, 'sx') * DEG, num(q, 'sy') * DEG, num(q, 'sz') * DEG];
    }
    const vel = v && (v.x !== fx[7] || v.y !== fx[8] || v.z !== fx[9]) ? [num(v, 'x'), num(v, 'y'), num(v, 'z')] : null;
    if (at || rot || vel || spin) world.place(id, at, rot, vel, spin);
  }
}

/*surface*/
/** What the `surface` of a solid or of tiles says, as text ('': it has none, or is a rigid body, which has its own friction and bounce). */
function skin(w: World, id: number): string {
  const s = w.get(id, 'surface');
  return s && !w.has(id, 'rigid') && (w.has(id, 'solid') || w.has(id, 'tiles')) ? `${s.friction} ${s.bounce} ${s.chars}` : '';
}
/** How the body of `id` is `made`, with its surface if it has one. A change of it makes the body anew, which wakes what lies on it. */
function worn(w: World, link: Link, id: number, made: BodyDesc): BodyDesc {
  const s = w.get(id, 'surface'), says = skin(w, id);
  if (!says) return made;
  made.friction = num(s!, 'friction'); made.bounce = num(s!, 'bounce');
  (link.skins ??= new Map()).set(id, says);
  return made;
}
/*/surface*/

/** Whether tile map `m` still is what its bodies were made from. */
function laidAs(w: World, m: number, laid: Laid | undefined): boolean {
  if (!laid) return false;
  const t = w.get(m, 'tiles')!, p = w.get(m, 'pos')!, o = laid.of;
  return t.rows === o[0] && t.solid === o[1] && t.size === o[2] && t.depth === o[3] && t.plane === o[4] && p.x === o[5] && p.y === o[6] && p.z === o[7]/*surface*/ && o[8] === skin(w, m)/*/surface*/;
}
/** The bodies of tile maps get keys below every entity id: map and number (`outline`) packed into one below zero, a small one
 * (which a Map finds sooner) unless the map has over 65,000 cells. */
const tileKey = (m: number, n: number): number => -(n < 1048576 ? m * 1048576 + n : 2 ** 44 + m * 2147483648 + n) - 1;
/** How far a body of a tile map stays under the faces it does not make, in cells; and how many cells it goes into the wall at most. */
const UNDER = 0.1, INTO = 4;
/**
 * How much blunter than drawn an edge is where no body can have it whole without a corner on a face, in cells: in 2D a corner of the outline
 * on a backend that takes boxes alone, in 3D the rim of the two broad faces too. The least that keeps every seam smooth.
 */
const RIM = [0.015, 0.05];
/**
 * How wide the edge of a broad face slopes away where it meets others, and how low it is at its end; and how far one goes on into the
 * next, which is also how far a strip reaches from the edge it lies over: its own slope, as much level as that one slopes away under it,
 * and a tenth of a cell where both are level. (Where the two level parts only met, a crate that came over was held by the one behind it
 * while it still lay on the slope of the one ahead, and tipped into the floor for some ticks.) In cells, found by measuring
 * (lab/tile-seams/README.ko.md). No further than that: a crate at rest touches every piece it lies on, and each contact is solved.
 */
const SLOPE = 0.2, LOW = 0.006, OVER = 2 * SLOPE + RIM[1] + 0.1;
/**
 * The bodies that make up the solid cells of a tile map: cells[i] is 1 where solid, `wide` to a row, with a border of empty ones.
 *
 * Not one for each cell. A crate that slides sinks into the floor by a hair, and there it met the side of the next cell's box, which
 * is as high as the floor: at a walk it stopped dead at one seam in a few. So each straight stretch of the outline, from corner to
 * corner, is the face of one body, and no body has a corner anywhere else on a face: the other sides of it are such stretches too, or
 * lie inside the wall, or are drawn in under the face (`UNDER`, `RIM`).
 *
 * Each is two numbers. i * 16 + kind, for its first cell i: kinds 0 to 3 have the stretch on their top, bottom, left or right, 6 is
 * n by h cells of the inside or (`deep`, a 3D scene) of the two broad faces, the top and the bottom of a floor plan. Then
 * (n * 65536 + h) * 512 + marks: n cells along the stretch and h into the wall, and of the marks 1 and 2 say that the wall goes on
 * before the stretch and after it, 4 and 8 that the side there is a stretch itself, 16 that the far side is one or is inside the wall,
 * 32 that it is a block by itself.
 *
 * Where a broad face is no rectangle, several of 6 meet, and what crosses there must neither drop into a gap nor run against a side.
 * Their marks are four times two bits, for the sides left, right, above and below. 2: all of it meets others, and it goes on into them
 * and slopes away there, under their level part. 1 (`slopes`): some of it does, and it slopes away before its edge. 0: it ends at its
 * edge. No slope may lie bare, or a ball at rest rolls down it: 8 to 15 are strips over them, with the same marks, along the side
 * kind % 4: 8 to 11 over a row of cells with nothing beside them on that side, 12 to 15 over this piece and the next. So every place of the
 * face is under the level part of some piece (tests/tileseams.test.ts). A crate still loses some speed at such a join, and is now and
 * then caught.
 *
 * With a `surface` (`skins`: 1 where a cell has it; 256 of the marks: the body has it) each body is of one ground. A stretch also ends where
 * the other ground begins (64 and 128: before it and after it), and there each of the two goes on under the other's face, falling away
 * from the edge: a hull on every backend, as boxes that end flush there stop a crate. A broad piece does so where a side has the mark 3.
 */
/** The first cell along side k (left, right, above, below) of the n by h cells from i on; and from a cell to the next one on that side. */
const side = (i: number, n: number, h: number, k: number, wide: number): number => (k === 1 ? i + n - 1 : k === 3 ? i + (h - 1) * wide : i);
const NEXT = (k: number, wide: number): number => (k === 0 ? -1 : k === 1 ? 1 : k === 2 ? -wide : wide);
function outline(cells: Uint8Array, wide: number, deep: boolean, slopes: boolean/*surface*/, skins?: Uint8Array/*/surface*/): { ids: Int32Array; what: Float64Array } {
  const ids: number[] = [], what: number[] = [], end = cells.length - wide;
  // Bit k: the stretch on side k of this cell has its body. `free`: cells no body has inside it yet.
  const done = new Uint8Array(cells.length), free = cells.slice();
  const all = (i: number, by: number, n: number, is: number): boolean => { for (; n > 0; n--, i += by) if (cells[i] !== is) return false; return true; };
  /*surface*/
  /** Whether the n cells from j on, by `by`, are of the ground cell i is of. */
  const alike = (i: number, j: number, by = 1, n = 1): boolean => { if (skins) for (; n > 0; n--, j += by) if (skins[i] !== skins[j]) return false; return true; };
  /*/surface*/
  /** How many of the h cells from s on, going `inn`, are bare on the side `to`, if that is one stretch which ends there and the wall after it: else 0. */
  const bare = (s: number, to: number, inn: number, h: number): number => {
    let t = 0;
    while (t < h && !cells[s + t * inn + to]) t++;
    return (t < h ? all(s + t * inn + to, inn, h - t, 1) : !cells[s + h * inn] || cells[s + h * inn + to]) ? t : 0;
  };
  for (let i = wide; i < end; i++) if (cells[i] === 1) for (let k = 0; k < 4; k++) {
    const by = k < 2 ? 1 : wide, inn = k === 0 ? wide : k === 1 ? -wide : k === 2 ? 1 : -1;
    if (cells[i - inn] || (cells[i - by] && !cells[i - by - inn]/*surface*/ && alike(i, i - by)/*/surface*/) || done[i] & (1 << k)) continue;
    let n = 1, h = 1, marks = 0;
    while (cells[i + n * by] && !cells[i + n * by - inn]/*surface*/ && alike(i, i + n * by)/*/surface*/) n++;
    const last = i + (n - 1) * by, on0 = cells[i - by], on1 = cells[last + by];
    while (all(i + h * inn - on0 * by, by, n + on0 + on1, 1)/*surface*/ && alike(i, i + h * inn, by, n)/*/surface*/) h++;
    // As deep as the wall is if all its sides then are stretches or inside it, else a few cells.
    for (; ; h = INTO) {
      const j = i + h * inn, l = last + h * inn, t0 = on0 ? 0 : bare(i, -by, inn, h), t1 = on1 ? 0 : bare(last, by, inn, h);
      const f0 = on0 ? cells[j - by] : cells[j] || t0 === h || (t0 && cells[j - by]), f1 = on1 ? cells[l + by] : cells[l] || t1 === h || (t1 && cells[l + by]);
      // Where the far side is drawn in, a side that is bare all the way down to it is too: its corner would be on that face.
      const far = f0 && f1, most = far ? h : h - 1;
      marks = on0 + on1 * 2 + (t0 && t0 <= most ? 4 : 0) + (t1 && t1 <= most ? 8 : 0) + (far ? 16 : 0) + (t0 === h && t1 === h && all(j, by, n, 0) ? 32 : 0)/*surface*/ + (on0 && !cells[i - by - inn] ? 64 : 0) + (on1 && !cells[last + by - inn] ? 128 : 0) + (skins?.[i] ? 256 : 0)/*/surface*/;
      if (h <= INTO || ((on0 || t0) && (on1 || t1) && far)) break;
    }
    const before = k < 2 ? 4 : 1, across = 1 << (k ^ 1);
    for (let b = 0, r = i; b < h; b++, r += inn) {
      if (marks & 4) done[r] |= before;
      if (marks & 8) done[r + (n - 1) * by] |= before * 2;
      for (let a = 0, c = r; a < n; a++, c += by) { free[c] = 0; if (marks & 32) cells[c] = 2; if (marks & 16 && b === h - 1) done[c] |= across; }
    }
    ids.push(i * 16 + k); what.push((n * 65536 + h) * 512 + marks);
    if (marks & 32) break;
  }
  // Of the broad faces. Bit k of `over`: the piece this cell is of goes on into others on its side k; of `tilt`: it slopes away there in itself.
  const over = new Uint8Array(deep ? cells.length : 0), tilt = over.slice(), first = ids.length, left = deep ? cells.slice() : free;
  /*surface*/
  /** Whether those n cells, and at a corner past them, are of cell i's ground: a piece may go on into them, level. (Where nothing slopes only they.) */
  const own = (i: number, j: number, by: number, n: number): boolean => alike(i, j, by, n) && (!slopes || [j - by, j + n * by].every((c) => !cells[c] || alike(i, c)));
  /*/surface*/
  for (let i = wide; i < end; i++) if (left[i] === 1) {
    let n = 1, h = 1;
    while (left[i + n] === 1/*surface*/ && alike(i, i + n)/*/surface*/) n++;
    next: for (; ; h++) { for (let a = 0; a < n; a++) if (left[i + h * wide + a] !== 1/*surface*/ || !alike(i, i + h * wide + a)/*/surface*/) break next; }
    for (let b = 0; b < h; b++) left.fill(0, i + b * wide, i + b * wide + n);
    let marks = 0;
    if (deep) for (let k = 0; k < 4; k++) {
      const by = k < 2 ? wide : 1, m = k < 2 ? h : n, s = side(i, n, h, k, wide), to = NEXT(k, wide), met = all(s + to, by, m, 1)/*surface*/ && own(i, s + to, by, m)/*/surface*/, some = !met && slopes && !all(s + to, by, m, 0);
      // All of it meets the other ground (or, where nothing slopes, some of it): not where it would come out at a corner.
      /*surface*/if (!met && skins && all(s + to - by, by, m + 2, 1) && (slopes ? !alike(i, s + to) && alike(s + to, s + to, by, m) : !alike(i, s + to, by, m))) { marks += 3 * 4 ** k; continue; }/*/surface*/
      if (met || some) for (let a = 0; a < m; a++) (met ? over : tilt)[s + a * by] |= 1 << k;
      marks += (met ? 2 : some ? 1 : 0) * 4 ** k;
    }
    /*surface*/if (skins?.[i]) marks += 256;/*/surface*/
    ids.push(i * 16 + 6); what.push((n * 65536 + h) * 512 + marks);
  }
  const strips: [number, number][] = [];
  if (slopes) for (let q = first; q < ids.length; q++) {
    const i = ids[q] >> 4, marks = what[q] % 512, size = (what[q] - marks) / 512, h = size % 65536, n = (size - h) / 65536;
    for (let k = 0; k < 4; k++) {
      if (((marks >> (2 * k)) & 3) !== 1) continue;
      const by = k < 2 ? wide : 1, m = k < 2 ? h : n, to = NEXT(k, wide), ends = k < 2 ? 12 : 3;
      // What has to lie over the slope at cell c: nothing where the next piece does (0), a strip to the rim where nothing is beside it (1),
      // one over both where the next one slopes away towards this one (2) or, going on over it, slopes at that end (3).
      const need = (c: number): number => (/*surface*/cells[c + to] && !alike(i, c + to) ? 4 : /*/surface*/!cells[c + to] ? 1 : tilt[c + to] & (1 << (k ^ 1)) ? 2 : tilt[c + to] & ends ? 3 : 0);
      for (let a = 0, c = side(i, n, h, k, wide), l = 1; a < m; a += l, c += l * by) {
        const what1 = need(c), w = /*surface*/what1 > 3 ? 1 : /*/surface*/Math.min(what1, 2);
        for (l = 1; a + l < m && need(c + l * by) === what1; l++);
        // (One over two pieces that slope towards each other is made once.)
        if (!what1 || (what1 === 2 && !(k & 1))) continue;
        // Its ends go on where the wall does.
        const on = (e: number): number => {
          if (!cells[e] || (!cells[e + to] && (w > 1/*surface*/ || what1 > 3/*/surface*/))) return 0;
          /*surface*/if (!alike(i, e) || (w > 1 && !alike(i, e + to))) return 3;/*/surface*/
          return 2;
        }, e0 = on(c - by), e1 = on(c + l * by);
        strips.push([(w > 1 && !(k & 1) ? c + to : c) * 16 + (w > 1 ? 12 : 8) + k, ((k < 2 ? w : l) * 65536 + (k < 2 ? l : w)) * 512 + 4 ** (k ^ 1) + (w > 1 ? 4 ** k : 0) + /*surface*/(what1 > 3 ? 3 * 4 ** k : 0) + (skins?.[i] ? 256 : 0) + /*/surface*/ (k < 2 ? e0 * 16 + e1 * 64 : e0 + e1 * 4)]);
      }
    }
  }
  strips.sort((a, b) => a[0] - b[0]);
  for (const [id, w] of strips) { ids.push(id); what.push(w); }
  return { ids: Int32Array.from(ids), what: Float64Array.from(what) };
}
/** Make the bodies of tile map `m` or, once something of it changed, bring them in line: only those that are others than before go or come. */
function lay(w: World, link: Link, m: number): void {
  const { world, maps } = link, t = w.get(m, 'tiles')!, p = w.get(m, 'pos')!, had = maps.get(m), of = TILE.map((f, k) => (k < 5 ? t[f] : p[f]));
  /*surface*/const sf = w.get(m, 'surface');
  of.push(skin(w, m));/*/surface*/
  const s = num(t, 'size'), depth = num(t, 'depth'), flat = t.plane === 'xz', deep = !link.flat && !world.planar;
  const rows = (t.rows as string).split('\n'), solid = t.solid as string, wide = rows.reduce((n, r) => Math.max(n, r.length), 0) + 2;
  const cells = new Uint8Array(wide * (rows.length + 2))/*surface*/, skins = sf && new Uint8Array(cells.length)/*/surface*/;
  for (let r = 0, ch = -1, is = 0; r < rows.length; r++) for (let c = 0, row = rows[r]; c < row.length; c++) {
    if (row.charCodeAt(c) !== ch) { ch = row.charCodeAt(c); is = +solid.includes(row[c]); }
    cells[(r + 1) * wide + c + 1] = is;
    /*surface*/if (skins && is && (!sf!.chars || (sf!.chars as string).includes(row[c]))) skins[(r + 1) * wide + c + 1] = 1;/*/surface*/
  }
  // (Not in a map so thin that the slopes of its two faces would meet, or nearly.)
  const slopes = deep && !world.boxes && depth > 4 * LOW * s;
  const { ids, what } = outline(cells, wide, deep, slopes/*surface*/, skins/*/surface*/), now = { of, wide, ids, what }, rim = RIM[+deep], under = Math.min(rim * s, depth / 4);
  // The same grid at the same place: a body with the number and the measures of one from before is that one. Both lists go up by the
  // number, first the stretches and then the rest, so one walk along both finds what is gone and what is new.
  const same = !!had && had.wide === wide && had.of.every((v, k) => k < 2 || v === of[k]), old = had?.ids ?? ids.subarray(0, 0), place = (id: number): number => id + ((id & 15) > 7 ? 2 : (id & 15) > 5 ? 1 : 0) * 2147483648;
  /*surface*/
  // How far a body falls in the half cell it goes on under other ground beside it. Too little is not under what a crate sinks in, or is
  // taken for a straight line; too much throws the crate up. Measured: 0.03 is best on Box2D (no crate of 48 was off by 5%), else 0.08.
  // `beyond`: how far, in cells, a broad piece goes on under other ground: its slope (wider where it falls as far as `fall`), and first
  // 0.05 level, so that by an edge both lie level for a tenth of a cell: where they only met there, a crate tipped into the floor for some ticks.
  const fall = Math.min(world.planar ? 0.03 : 0.08, 0.1 * s), beyond = depth > 4 * (world.boxes ? fall : LOW * s) ? (world.boxes ? 0.4 : SLOPE + RIM[1]) : 0;
  /** Whether a broad piece slopes at a side with this mark: where a backend takes boxes alone, only under other ground. */
  const sloped = (mark: number): boolean => slopes || (mark & 3) === 3;
  /*/surface*/
  let o = 0;
  if (!same) for (; o < old.length; o++) world.removeBody(tileKey(m, old[o]));
  /*pass*/const lets = link.pass?.of.get(m);/*/pass*/
  // One description, written over for each: a backend reads it at once, and a big map has thousands.
  const half = [0, 0, 0], at = [0, 0, 0], pts: number[] = [], pieces = [pts], X0 = num(p, 'x'), Y0 = num(p, 'y'), Z0 = num(p, 'z');
  const body: BodyDesc = { kind: 'fixed', shape: 'box', rot: [0, 0, 0, 1], vel: [0, 0, 0], spin: [0, 0, 0], density: 1, bounce: 0, friction: 0.5, half, at, hull: undefined };
  const corner = (a: number, b: number, d: number): void => { if (flat) pts.push(a, d, b); else pts.push(a, b, d); };
  for (let q = 0; q < ids.length; q++) {
    for (; o < old.length && place(old[o]) < place(ids[q]); o++) world.removeBody(tileKey(m, old[o]));
    if (old[o] === ids[q]) {
      if (had!.what[o++] === what[q]) continue;
      world.removeBody(tileKey(m, ids[q]));
    }
    const kind = ids[q] & 15, i = ids[q] >> 4, marks = what[q] % 512, size = (what[q] - marks) / 512, h = size % 65536, n = (size - h) / 65536;
    // Along the stretch from a0 to a1, and into the wall from b0 to b1, in cells; where the wall goes on, for half a cell with it.
    const down = kind === 2 || kind === 3, broad = deep && kind > 5, on0 = kind > 5 ? 0 : marks & 1, on1 = kind > 5 ? 0 : (marks >> 1) & 1, first = down ? (i / wide) | 0 : i % wide;
    let a0 = first - on0 / 2, a1 = first + n + on1 / 2;
    let b0 = down ? i % wide : (i / wide) | 0, b1 = b0 + h;
    const back = kind > 5 || marks & 16 ? 0 : UNDER;
    if (kind === 1 || kind === 3) { b1 = b0 + 1; b0 = b1 - h + back; } else b1 -= back;
    if (broad) {
      // How far a side is in from the edge of its cells: `rim` in; on into others (2), or under other ground (3); a strip (1) as far as it reaches over its cell.
      const inn = (mark: number): number => (/*surface*/mark > 2 ? -beyond : /*/surface*/mark > 1 ? -OVER : mark && kind > 7 ? 1 - OVER : rim);
      a0 += inn(marks & 3);
      a1 -= inn((marks >> 2) & 3);
      b0 += inn((marks >> 4) & 3);
      b1 -= inn((marks >> 6) & 3);
    } else if (kind < 6 && world.boxes) {
      if (!(marks & 5)) a0 += rim;
      if (!(marks & 10)) a1 -= rim;
    }
    // Half its size, and its middle from the map's corner: along x and along the rows' way, in units; `z`, half its depth.
    const u = ((down ? b1 - b0 : a1 - a0) / 2) * s, v = ((down ? a1 - a0 : b1 - b0) / 2) * s, x = ((down ? b0 + b1 : a0 + a1) / 2 - 1) * s, y = ((down ? a0 + a1 : b0 + b1) / 2 - 1) * s;
    const z = depth / 2 - (deep && kind < 6 && !(marks & 32) ? under : 0);
    pts.length = 0;
    if (kind < 4 && (!world.boxes && !(marks & 5 && marks & 10)/*surface*/ || marks & 192/*/surface*/)) {
      // The far side is shorter by what is drawn in at a corner of the outline.
      const e = UNDER * s, f = kind & 1 ? -1 : 1, to = down ? v : u, o = f * (down ? u : v), l = marks & 5 ? to : to - e, g = marks & 10 ? to : to - e;
      for (let d = -z; d <= z; d += 2 * z) {
        /*surface*/if (marks & 192) {
          // Where it goes on under other ground its face ends at the edge, half a cell in, and falls away from there.
          const near = (b: number, a: number): void => { if (down) corner(b, a, d); else corner(a, b, d); };
          for (const [way, is] of [[-1, marks & 64], [1, marks & 128]]) {
            near(-o + (is ? f * fall : 0), way * to);
            if (is) near(-o, way * (to - s / 2));
          }
          near(o, -l); near(o, g);
        } else/*/surface*/ if (down) { corner(-o, -to, d); corner(-o, to, d); corner(o, -l, d); corner(o, g, d); } else { corner(-to, -o, d); corner(to, -o, d); corner(-l, o, d); corner(g, o, d); }
        if (world.planar) break;
      }
    }
    if (broad && marks & 255 && (slopes/*surface*/ || (beyond && [0, 2, 4, 6].some((k) => ((marks >> k) & 3) > 2))/*/surface*/)) {
      const e = /*surface*/world.boxes ? fall : /*/surface*/LOW * s, k = /*surface*/world.boxes ? beyond * s : /*/surface*/SLOPE * s;
      for (const d of [-1, 1]) for (const a of [-1, 1]) for (const b of [-1, 1]) {
        const p = /*surface*/sloped(marks >> (a < 0 ? 0 : 2)) && /*/surface*/marks & (a < 0 ? 3 : 12) ? k : 0, q = /*surface*/sloped(marks >> (b < 0 ? 4 : 6)) && /*/surface*/marks & (b < 0 ? 48 : 192) ? k : 0;
        corner(a * (u - p), b * (v - q), d * z);
        if (p || q) corner(a * u, b * v, d * (z - e));
      }
    }
    half[0] = u; half[1] = flat ? z : v; half[2] = flat ? v : z;
    at[0] = X0 + x; at[1] = flat ? Y0 + depth / 2 : Y0 + y; at[2] = flat ? Z0 + y : Z0 + depth / 2;
    /*surface*/if (sf) { body.bounce = marks & 256 ? num(sf, 'bounce') : 0; body.friction = marks & 256 ? num(sf, 'friction') : 0.5; }/*/surface*/
    body.density = 1; body.hull = pts.length ? pieces : undefined;
    const key = tileKey(m, ids[q]);
    world.addBody(key, body);
    /*pass*/if (lets) world.filter!(key, lets);/*/pass*/
  }
  for (; o < old.length; o++) world.removeBody(tileKey(m, old[o]));
  maps.set(m, now);
}
/** What of a tile map its bodies are made from (`Laid.of`): the first five of `tiles`, the rest of `pos`. */
const TILE = ['rows', 'solid', 'size', 'depth', 'plane', 'x', 'y', 'z'];

/*pass*/
/**
 * Give the backend's bodies their filters (`pass`): each is in the group of what lists it, and what it lists itself it does not
 * meet. Only when something that says so changed since the last time; a body whose filter stays is not touched.
 */
function passSync(w: World, link: Link): void {
  const { world, kinds, maps } = link, pass = w.comps.get('pass'), tags = w.comps.get('tag'), { refs, groups, of, stamp } = link.pass ??= { refs: new Set(), groups: [''], of: new Map(), stamp: [] };
  const now = [w.version, changes.n, pass?.writes, tags?.writes];
  if (now.every((v, i) => v === stamp[i])) return;
  Object.assign(stamp, now);
  const names = tags?.cols[tags.schema.at.get('name')!], hashed = new Map<string, string>();
  const list = (): void => {
    for (const p of pass?.values() ?? []) for (const r of refsOf(p.what as string)) refs.add(r);
    for (const r of refs) if (r[0] === '#') hashed.set(r.slice(1), r);
  };
  list();
  // A body's group is what of it some `pass` lists: NAME, #TAG or NAME#TAG.
  const groupOf = (id: number): number => {
    const n = w.names[id]!, r = names ? tags!.at(id) : -1, by = (refs.has(n) ? n : '') + (r < 0 ? '' : hashed.get(names![r]) ?? ''), g = groups.indexOf(by);
    return g < 0 ? groups.push(by) - 1 : g;
  };
  const fail = (msg: string, hint: string): never => { throw new KilnFail([{ code: 'K141', file: 'scene', line: 0, msg, hint }]); };
  const all = [...new Set([...kinds.keys(), ...maps.keys()])];
  let group = all.map(groupOf);
  // No number is left: what nothing lists or is any more gives its up, and the rest are numbered again.
  if (groups.length > world.groups) { refs.clear(); hashed.clear(); groups.length = 1; list(); group = all.map(groupOf); }
  if (groups.length > world.groups) fail(`pass lists more than ${world.groups - 1} kinds of bodies, the most physics=${w.physics} can tell apart`, 'list a #tag that many share, not each by its name');
  all.forEach((id, i) => {
    const had = of.get(id), own = pass?.has(id) ? refsOf(w.get(id, 'pass')!.what as string) : [];
    let low = -1, high = -1;
    if (own.length) groups.forEach((by, g) => {
      const [n, t] = by.split('#');
      if (!own.includes(n) && !own.includes(`#${t}`)) return;
      if (g < 32) low &= ~(1 << g); else high &= ~(1 << (g - 32));
    });
    if (had ? had.group === group[i] && had.low === low && had.high === high : !group[i] && low === high && low === -1) return;
    // (Movers, solids and tiles go through each other in the step itself: only what a rigid body meets is the backend's.)
    const as: Lets = { group: group[i], low, high };
    of.set(id, as);
    if (kinds.has(id)) world.filter(id, as);
    if (maps.has(id)) for (const n of maps.get(id)!.ids) world.filter(tileKey(id, n), as);
  });
}
/*/pass*/

const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

/** Where an impulse or a force acts when it names a point off the centre (world axes); else undefined. */
function spot(world: Link['world'], id: number, c: Comp): number[] | undefined {
  if (!c.ox && !c.oy && !c.oz) return undefined;
  world.read(id, out);
  SPOT[0] = out[0] + num(c, 'ox'); SPOT[1] = out[1] + num(c, 'oy'); SPOT[2] = out[2] + num(c, 'oz');
  return SPOT;
}
/** The gap a mover keeps to a rigid body, in fixed-point: 1/128 of a unit. */
const SKIN = ONE >> 7;
/** How much thinner, in units, a mover's box is cast across its way: half the gap. */
const LEEWAY = 1 / 256;
/** How near, in units, a mover's straight path may pass a rigid body before the backend has them touch. */
const REACH = 1 / 64;

/** Whether a walker (centre `was`, half sizes `half`) that went `go` along axis `a`, and `b` and `c` along the two others, passed a body within a contact's reach. */
function grazes(world: Link['world'], go: number, a: number, b: number, c: number, was: ArrayLike<number>, half: number[], as?: Lets): boolean {
  if (!go) return false;
  const k = a ? 0 : 1, m = a === 2 ? 1 : 2, wide = world.near! + REACH, sign = go > 0 ? 1 : -1;
  WIDE[a] = half[a] - REACH / 2; VEC[a] = was[a] - sign * REACH / 2;
  WIDE[k] = half[k] + wide + Math.abs(b) / 2; VEC[k] = was[k] + b / 2;
  WIDE[m] = half[m] + wide + Math.abs(c) / 2; VEC[m] = was[m] + c / 2;
  DIR[0] = DIR[1] = DIR[2] = 0; DIR[a] = sign;
  const by = world.cast(WIDE, VEC, DIR, go * sign + 2 * REACH, as);
  if (!by) return false;
  // What its own face meets it pushes, and only what the face goes by is not to be struck. (Its own steps stop short of a body; the lift it
  // rides takes it on into one: a crate on its head was not pushed up but gone into, 0.7 deep.)
  WIDE[k] = Math.max(half[k] / 2, half[k] - LEEWAY); WIDE[m] = Math.max(half[m] / 2, half[m] - LEEWAY); VEC[k] = was[k] + b; VEC[m] = was[m] + c;
  const dist = by.dist, met = world.cast(WIDE, VEC, DIR, go * sign + 2 * REACH, as);
  return !met || met.dist > dist + LEEWAY;
}

/**
 * Whether body `key` is beside the mover (centre `at`, half sizes `half`) rather than ahead of it
 * along axis `a`: level with it along `a` (sharing more than `LEEWAY`) and against one of its sides
 * (sharing less than the gap across some other axis). Boxes as the scene gives them, unturned.
 */
function beside(w: World, key: number, a: number, at: number[], half: number[]): boolean {
  const b = w.get(key, 'box');
  if (!b) return false;
  (w.link as Link).world.read(key, out);
  let side = false;
  for (let k = 0; k < 3; k++) {
    const its = num(b, k === 0 ? 'w' : k === 1 ? 'h' : 'd') / 2;
    const shared = Math.min(at[k] + half[k], out[k] + its) - Math.max(at[k] - half[k], out[k] - its);
    if (k === a) { if (shared <= LEEWAY) return false; } else if (shared < SKIN / ONE) side = true;
  }
  return side;
}

/** How near, in units, a body lies to a mover's top, or how far in, to be its load. */
const RESTS = 0.02;
/** The axis gravity goes along most (y, x, z among equals), and which way is up along it: 0 where nothing falls. */
let fall = 1, up = 0;
function upOf(w: World): number {
  const x = Math.abs(w.gx), y = Math.abs(w.gy), z = Math.abs(w.gz);
  fall = y >= x && y >= z ? 1 : x >= z ? 0 : 2;
  const g = fall === 1 ? w.gy : fall === 0 ? w.gx : w.gz;
  return up = g > 0 ? -1 : g < 0 ? 1 : 0;
}
/** How far body `key`, read into `out`, reaches from its centre along axis `a` to the side of `side` (1 or -1), as it stands turned. */
function extent(w: World, key: number, a: number, side: number): number {
  const b = w.get(key, 'box')!, x = out[3], y = out[4], z = out[5], q = out[6], h0 = num(b, 'w') / 2, h1 = num(b, 'h') / 2, h2 = num(b, 'd') / 2;
  // A round one by its own axis (its y) seen along `a` (`m`), any other by its box's three half sides seen along it.
  const m = a === 0 ? 2 * (x * y - z * q) : a === 1 ? 1 - 2 * (x * x + z * z) : 2 * (y * z + x * q), flat = Math.sqrt(Math.max(0, 1 - m * m)) * h0;
  switch (w.get(key, 'rigid')?.shape) {
    case 'ball': return h0;
    case 'capsule': return Math.abs(m) * Math.max(0, h1 - h0) + h0;
    case 'cylinder': return Math.abs(m) * h1 + flat;
    case 'cone': return Math.max(side * m * h1, -side * m * h1 + flat);
  }
  return a === 0 ? Math.abs(1 - 2 * (y * y + z * z)) * h0 + Math.abs(m) * h1 + Math.abs(2 * (x * z + y * q)) * h2
    : a === 1 ? Math.abs(2 * (x * y + z * q)) * h0 + Math.abs(m) * h1 + Math.abs(2 * (y * z - x * q)) * h2
    : Math.abs(2 * (x * z - y * q)) * h0 + Math.abs(m) * h1 + Math.abs(1 - 2 * (x * x + y * y)) * h2;
}
/** How far body `key` reaches down into a mover (centre `at`, half sizes `half`) from its top; less than 0, above it. Leaves the body's read in `out`. */
function into(w: World, key: number, at: ArrayLike<number>, half: ArrayLike<number>): number {
  if (!w.has(key, 'box')) return -Infinity;
  (w.link as Link).world.read(key, out);
  return (at[fall] - out[fall]) * up + half[fall] + extent(w, key, fall, -up);
}
/** How far a box (corner, size, in fixed-point) can go along an axis before something solid: src/sim.ts `headroom`. */
export type Clear = (id: number, cur: number[], size: number[], a: number, want: number) => number;
/**
 * How far up, to `want`, a load can be taken: to what is solid over it, or to a body over it and as far as that one can go, and so on.
 * Asked as the box that holds it, a little narrower: what it leans on at its side is not over it. `pace`: it and those over it that no
 * step has moved yet are given this speed up: a backend may find no contact in a body's first step (Rapier).
 */
function room(w: World, key: number, want: number, clear: Clear, more = 8, pace = 0): number {
  const { world, fresh, joints, kinds } = w.link as Link, cur = [0, 0, 0], size = [0, 0, 0], at = [0, 0, 0], half = [0, 0, 0], tie = joints.get(key);
  // One that a joint holds at its height goes nowhere, unless the joint is one that breaks: a lift went up to 0.3 into it before it stopped.
  if (tie && (tie.made[0] === 'fixed' || (tie.made[0] === 'slider' && tie.made[5] !== 'xyz'[fall])) && (tie.to === null || kinds.get(tie.to) === 'fixed') && !w.get(key, 'joint')!.break) return 0;
  world.read(key, out);
  const top = extent(w, key, fall, up), slow = pace - out[7 + fall] * up;
  if (pace > 0 && slow > 0 && fresh.has(key)) world.push(key, AXES[fall].map((x) => x * up * slow * world.mass(key)));
  for (let k = 0; k < 3; k++) {
    if (k === fall) { half[k] = RESTS / 2; at[k] = out[k] + up * (top + RESTS / 2 + 1 / 1024); cur[k] = toFx(up > 0 ? out[k] : out[k] - top); size[k] = toFx(top); continue; }
    const lo = extent(w, key, k, -1), hi = extent(w, key, k, 1), thin = Math.min(RESTS, (lo + hi) / 4);
    half[k] = (lo + hi) / 2 - thin; at[k] = out[k] + (hi - lo) / 2; cur[k] = toFx(at[k] - half[k]); size[k] = toFx(2 * half[k]);
  }
  let far = Math.abs(clear(key, cur, size, fall, up * toFx(want))) / ONE;
  if (far > 0 && more > 0) {
    const hit = world.cast(half, at, AXES[fall].map((x) => x * up), far, (w.link as Link).pass?.of.get(key));
    if (hit && hit.key !== key) far = Math.min(far, hit.dist + room(w, hit.key, far - hit.dist, clear, more - 1, pace));
  }
  return far;
}
/**
 * Whether body `key` lies on a mover that hangs: its nearest point is within `RESTS` of the mover's top. Such a load is not
 * in the mover's way, up or along: the backend takes it with the mover's speed. One that cannot give way (a crate under a
 * roof) is soon further in than that, and stops the mover as any body.
 */
function rests(w: World, key: number, at: ArrayLike<number>, half: ArrayLike<number>): boolean {
  const d = into(w, key, at, half);
  return d < RESTS && d > -RESTS;
}
/**
 * Whether body `key`, over a mover that goes `pace` up a tick (fixed-point), goes nearly as fast itself, so that it comes down on the mover in
 * the backend's own time: its load too. (Struck as a body in the way it was given the mover's speed anew every tick, and went on a hair
 * over it, held by no friction, until it was past its edge.)
 */
function settles(w: World, key: number, at: ArrayLike<number>, half: ArrayLike<number>, pace: number): boolean {
  return into(w, key, at, half) < RESTS && pace / ONE - (out[7 + fall] * up) / w.hz <= RESTS;
}
/** A box grown by `by`, less the strip at its top where loads lie: `at` and `half` are changed. */
function topless(at: { [k: number]: number }, half: { [k: number]: number }, by: number): void {
  const strip = Math.min(RESTS + by, half[fall] / 2);
  half[fall] -= strip; at[fall] -= up * strip;
}
/** Whether what a body gave a mover goes along gravity more than sideways: it touches its top (or its underside), not a side. */
function onTop(t: { j: number[] }): boolean {
  const along = Math.abs(t.j[fall]);
  return along >= Math.abs(t.j[(fall + 1) % 3]) && along >= Math.abs(t.j[(fall + 2) % 3]);
}
/**
 * How far up, to `want`, mover `id` can take what lies on it, and which load stops it: `key`, which it met, and those that pressed on its
 * top in the last step, which a cast that met one does not tell. One further in than a load lies stops it at once.
 */
function lifted(w: World, id: number, key: number, at: number[], half: number[], want: number, clear: Clear): { go: number; id: number } | null {
  const touched = (w.link as Link).world.touching(id);
  let go = want, by = -1;
  for (let i = -1; i < touched.length && go > 0; i++) {
    const load = i < 0 ? key : touched[i].key;
    if (i >= 0 && (load === key || !onTop(touched[i]))) continue;
    const d = into(w, load, at, half);
    if ((out[fall] - at[fall]) * up <= 0) continue;
    const can = d >= RESTS ? 0 : Math.max(0, -d) + room(w, load, go, clear);
    // (Less by more than what the distances are rounded to.)
    if (can < go - 1 / 4096) { go = can; by = load; }
  }
  return by < 0 ? null : { go: up * Math.floor(go * ONE), id: by };
}
/**
 * How far up, to `want` (fixed-point), a lift can take the mover `id` (corner `cur`, `size`) that stands on it: as far as the bodies on its
 * head can go. Under a roof the two would be pressed together, and the mover shot out at a side.
 */
export function rise(w: World, cur: number[], size: number[], a: number, want: number, id: number, clear: Clear): number {
  if (upOf(w) * want <= 0 || a !== fall) return want;
  const { world, pass } = w.link as Link, half = [0, 0, 0], at = [0, 0, 0], far = Math.abs(want) / ONE, touched = world.touching(id);
  for (let k = 0; k < 3; k++) { half[k] = size[k] / ONE / 2; at[k] = cur[k] / ONE + half[k]; }
  let go = far;
  // `gap`: from the mover to the body. Less than 0 where it was taken on towards the body already this tick (no step has moved the body yet).
  const over = (key: number, gap: number): void => { go = Math.min(go, Math.max(0, gap + room(w, key, go - gap, clear))); };
  const hit = world.cast(half, at, AXES[fall].map((x) => x * up), far, pass?.of.get(id));
  if (hit) over(hit.key, hit.dist > 0 ? hit.dist : Math.min(0, -into(w, hit.key, at, half)));
  for (const t of touched) {
    if (t.key === hit?.key || !onTop(t)) continue;
    const d = into(w, t.key, at, half);
    if ((out[fall] - at[fall]) * up > 0) over(t.key, -d);
  }
  return go < far - 1 / 4096 ? up * Math.floor(go * ONE) : want;
}
/**
 * Whether body `key`, met on the line `advance` cast (`VEC`, `DIR`, `WIDE`, `len`) for a mover that hangs, is only its load going
 * with it, and nothing else is on that line. `sweep` let the mover on with its load: it did not go round it. Asked again
 * without the strip where loads lie, for a body the load hid.
 */
function carries(w: World, key: number, half: number[], len: number, as?: Lets): boolean {
  if (!upOf(w) || !rests(w, key, VEC, half)) return false;
  // (The strip as high as it rises besides, or it would meet the load where it was.)
  topless(VEC, WIDE, REACH + Math.max(0, DIR[fall] * up * len) / 2);
  return !(w.link as Link).world.cast(WIDE, VEC, DIR, len, as);
}

/** What `sweep` works with: made once, as it runs for every mover on every axis and none of it outlives the call (nothing it calls sweeps). */
const SWEEP = { half: [0, 0, 0], from: [0, 0, 0], dir: [0, 0, 0], thin: [0, 0, 0], at: [0, 0, 0] };

/**
 * The box (corner `cur`, `size`) of the mover `id` wants to go `want` along axis `a`, all in fixed-point;
 * `pace` is what it would cover this tick with nothing in its way. If a rigid body is in the
 * way, returns how far it can go instead and which entity stopped it, and gives that body a
 * shove: the two meet like lumps of clay (the body ends up no faster than the mover),
 * weighted by their masses, the mover's being its box volume. For one that hangs (it has no `body`), what
 * lies on it goes with it and is not in its way. `on` is what it stands on, or -1: a rigid body under its feet takes the shove back.
 */
export function sweep(w: World, cur: number[], size: number[], a: number, want: number, pace: number, id: number, clear: Clear, on = -1): { go: number; id: number } | null {
  const { world, pass } = w.link as Link, as = pass?.of.get(id), hangs = !w.has(id, 'body');
  const sign = want > 0 ? 1 : -1, half = SWEEP.half, from = SWEEP.from, dir = SWEEP.dir, thin = SWEEP.thin;
  for (let k = 0; k < 3; k++) { half[k] = thin[k] = size[k] / ONE / 2; from[k] = cur[k] / ONE + half[k]; dir[k] = k === a ? sign : 0; }
  let hit = world.cast(half, from, dir, (want * sign) / ONE, as);
  // Touching at once, within the gap, or level with the box along its way and against its side: the body may be
  // beside the box rather than ahead (the mover stood pressed to it, then went along it; or it rises
  // past the side of a crate it walked up to). A cast that starts flush with a body's side can meet
  // it some way along. Asked again a hair thinner across its way, a body beside it is not met, and
  // the mover slides along it.
  if (hit && (hit.dist < SKIN / 2 / ONE || beside(w, hit.key, a, from, half))) {
    for (let k = 0; k < 3; k++) if (k !== a) thin[k] = Math.max(thin[k] / 2, thin[k] - LEEWAY);
    hit = world.cast(thin, from, dir, (want * sign) / ONE, as);
  }
  if (!hit) return null;
  if (hangs && upOf(w) && (rests(w, hit.key, from, half) || (a === fall && sign === up && settles(w, hit.key, from, half, pace * sign)))) {
    if (a === fall) {
      if (sign === up) {
        const less = lifted(w, id, hit.key, from, half, (want * sign) / ONE, clear);
        if (!less && (w.link as Link).fresh.has(hit.key)) room(w, hit.key, (want * sign) / ONE, clear, 8, (pace * sign * w.hz) / ONE);
        return less;
      }
    } else {
      const at = SWEEP.at;
      at[0] = from[0]; at[1] = from[1]; at[2] = from[2];
      topless(at, thin, 0);
      hit = world.cast(thin, at, dir, (want * sign) / ONE, as);
      if (!hit) return null;
    }
  }
  // The mover stops a hair short of the body. A solver lets a pressed body give a little
  // (into a wall, say) and spring back; a mover that followed it all the way would end up inside it.
  const go = Math.max(0, Math.floor(hit.dist * ONE) - SKIN);
  if (go >= want * sign) return null;
  world.read(hit.key, out);
  const closing = ((pace * w.hz) / ONE - out[7 + a]) * sign;
  // A mover that is only being moved aside (pace 0) does not strike what it comes up against.
  if (pace !== 0 && closing > 0) {
    const mine = half[0] * half[1] * half[2] * 8, its = world.mass(hit.key);
    const shove = AXES[a].map((x) => (x * sign * closing * mine * its) / (mine + its));
    // It pushes off from what it stands on. Left out, a crate walked against from its own top took the hero along ever faster, and so did
    // a plank on ice with a crate on it that the hero walked into (295 units in 6 seconds).
    const off = on >= 0 && a !== 1 && w.gy > 0 && (w.link as Link).kinds.get(on) === 'dynamic';
    if (!off || on !== hit.key) world.push(hit.key, shove);
    if (off && on !== hit.key) world.push(on, shove.map((x) => -x));
  }
  return { go: go * sign, id: hit.key };
}

/**
 * One tick of rigid-body physics: called by `step` after the fixed-point movers have moved.
 * `nudge` moves a mover along one axis by up to a fixed-point distance, stopping at whatever
 * is in its way, and returns how far it went.
 */
export function advance(w: World, nudge: (id: number, a: number, want: number) => number): void {
  const link = w.link as Link, { world, kinds, seen, fixed, still, placed, held } = link;
  for (let n = 0, ids = movingOf(link); n < ids.length; n++) {
    const id = ids[n];
    const p = w.get(id, 'pos')!, b = w.get(id, 'box')!, half = HALF, at = AT, turned = turns(w, id);
    // Where it was sent last tick, in fixed-point: one that has not moved stays, and nothing is worked out in floats.
    let last = held.get(id);
    if (!turned && last && last[0] === p.x && last[1] === p.y && last[2] === p.z && last[3] === b.w && last[4] === b.h && last[5] === b.d) {
      world.hold(id);
      continue;
    }
    if (!last) held.set(id, last = new Int32Array(6));
    last[0] = p.x as number; last[1] = p.y as number; last[2] = p.z as number; last[3] = b.w as number; last[4] = b.h as number; last[5] = b.d as number;
    numTo(half, 0, b, 'w'); numTo(half, 1, b, 'h'); numTo(half, 2, b, 'd');
    half[0] /= 2; half[1] /= 2; half[2] /= 2;
    numTo(at, 0, p, 'x'); numTo(at, 1, p, 'y'); numTo(at, 2, p, 'z');
    at[0] += half[0]; at[1] += half[1]; at[2] += half[2];
    // A mover goes one axis at a time, and every leg was swept. The backend takes it straight
    // from where it was to where it is. Where that line cuts through a body the legs went
    // round (up past the edge of a crate, then over it), the mover is put there instead: it
    // touched nothing on its way, so it strikes nothing.
    let put = false, was: Float32Array | undefined;
    if (!w.has(id, 'solid') && w.has(id, 'vel')) {
      // Where the backend has it: where the last tick sent it, as the backend holds it (32-bit floats).
      // The backend is asked only the first time; a read hands every value over as a new object.
      was = placed.get(id);
      if (!was) {
        world.read(id, out);
        placed.set(id, was = Float32Array.of(out[0], out[1], out[2]));
      }
      /*play*/if (probe.check) checkPlaced(w, link, id, was);/*/play*/
      const dx = at[0] - was[0], dy = at[1] - was[1], dz = at[2] - was[2], len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (len > 0 && world.near && w.has(id, 'body')) {
        // A walker that goes by a body closer than a contact reaches, or by one that is in its way by less than the backend's cast sees: driven
        // on, it would strike that corner or sliver, though its sweep found nothing ahead. The next crate of a row that it walks along took
        // it for a blow and flew up, or pushed it back as far as it had come; a crate between it and a wall was shot at it. Asked along
        // each axis it went, by a box as wide as contacts reach and all the way the other axes took it, whose face starts a reach behind its own.
        const as = link.pass?.of.get(id);
        put = grazes(world, dx, 0, dy, dz, was, half, as) || grazes(world, dy, 1, dx, dz, was, half, as) || grazes(world, dz, 2, dx, dy, was, half, as);
      } else if (+(dx !== 0) + +(dy !== 0) + +(dz !== 0) > 1) {
        VEC[0] = was[0]; VEC[1] = was[1]; VEC[2] = was[2]; DIR[0] = dx / len; DIR[1] = dy / len; DIR[2] = dz / len;
        // Cast a contact's reach wider: a line that passes a body closer than that still strikes it in the
        // backend (its contacts reach across a small gap), and a crate held to a wall is squeezed out.
        WIDE[0] = half[0] + REACH; WIDE[1] = half[1] + REACH; WIDE[2] = half[2] + REACH;
        const as = link.pass?.of.get(id), hit = world.cast(WIDE, VEC, DIR, len, as);
        put = !!hit && !(!w.has(id, 'body') && carries(w, hit.key, half, len, as));
      }
    }
    world.moveKinematic(id, at, put, turned ? turnOf(w, id, TURN) : undefined);
    // A 32-bit list rounds what it is given as the backend does.
    if (was) { was[0] = at[0]; was[1] = at[1]; was[2] = at[2]; }
  }
  // Pushes that the scene or a script asked for: a force every tick, an impulse once.
  for (let n = 0, ids = find(w, FORCES); n < ids.length; n++) {
    const id = ids[n], f = w.get(id, 'force')!;
    if (kinds.get(id) !== 'dynamic') continue;
    VEC[0] = num(f, 'x') / w.hz; VEC[1] = num(f, 'y') / w.hz; VEC[2] = num(f, 'z') / w.hz;
    world.push(id, VEC, spot(world, id, f));
  }
  // Keys that push: a force along what is held, unless the body already goes that fast that way.
  for (let n = 0, ids = find(w, DRIVES); n < ids.length; n++) {
    const id = ids[n];
    if (kinds.get(id) !== 'dynamic') continue;
    const d = w.get(id, 'drive')!, pl = d.player as number, v = w.get(id, 'vel')!;
    let along = (w.on('right', pl) ? 1 : 0) - (w.on('left', pl) ? 1 : 0), across = (w.on('down', pl) ? 1 : 0) - (w.on('up', pl) ? 1 : 0);
    const top = d.top as number, flat = d.plane !== 'xy', f = num(d, 'power') / w.hz;
    // Player 1's keys held over a 3D view turned off a quarter push the way `walk` says (the part `arm`, as ctrl in src/sim.ts).
    const e = w.get(find(w, EYES)[0], 'eye');
    if (pl === 1 && flat && (e?.wx || e?.wz)) { along = num(e!, 'wx'); across = num(e!, 'wz'); }
    if (!along && !across) continue;
    const vx = v.x as number, vo = (flat ? v.z : v.y) as number;
    const px = along && !(top && vx * along >= top) ? along * f : 0, po = across && !(top && vo * across >= top) ? across * f : 0;
    if (!px && !po) continue;
    VEC[0] = px; VEC[1] = flat ? 0 : po; VEC[2] = flat ? po : 0;
    world.push(id, VEC);
  }
  for (let n = 0, ids = find(w, IMPULSES); n < ids.length; n++) {
    const id = ids[n];
    if (kinds.get(id) !== 'dynamic') continue;
    const j = w.get(id, 'impulse')!;
    VEC[0] = num(j, 'x'); VEC[1] = num(j, 'y'); VEC[2] = num(j, 'z');
    world.push(id, VEC, spot(world, id, j));
    w.drop(id, 'impulse');
  }
  // A joint that may break is weighed by how its body's speed changes in the step: its speed is taken just before.
  const weighing = link.breaks!;
  if (weighing) for (let n = 0, ids = tiedOf(link); n < ids.length; n++) {
    const id = ids[n];
    let v = before.get(id);
    if (!v) before.set(id, v = new Float64Array(3));
    world.read(id, out);
    v[0] = out[7]; v[1] = out[8]; v[2] = out[9];
  }
  // For `profile`: what was handed to the backend, then its own step; reading it back is timed by step.
  /*play*/probe.at?.('feed');/*/play*/
  world.step();
  // (Clearing an empty set makes it anew inside.)
  if (link.fresh.size) link.fresh.clear();
  /*play*/probe.at?.('solver');/*/play*/
  if (weighing) snap(w, link);

  // Bodies move the movers they ran into. To the backend a mover has no mass to speak of: it
  // is a wall that walks, and a body that hits it loses all its speed towards it. Here the
  // mover takes its share of that blow, as if it weighed its box's volume, and is moved by
  // what the share amounts to in one tick; the body gets back what the mover did not take.
  // A mover that cannot give way (its back to a wall, its feet on the floor) takes nothing,
  // and the blow stays what the backend made of it.
  for (let n = 0, ids = movingOf(link); n < ids.length; n++) {
    const id = ids[n];
    if (w.has(id, 'solid') || !w.has(id, 'vel')) continue;
    const touched = world.touching(id, !w.has(id, 'body'));
    if (touched.length) pressed(w, world, id, touched, nudge);
  }

  // The backend's result, rounded to fixed-point, becomes what the rest of the engine sees.
  // A body asleep now and at the last read has not moved since (whatever moves it wakes it
  // first), so its mirror already holds this and one question replaces four reads and the writing back.
  /*block*/if (world.planarBlock) mirrorPlane(w, link);
  else if (world.spaceFixed) mirrorSpace(w, link);
  else/*/block*/ mirrorBodies(w, link);
  /*play*/if (probe.check) checkMirror(w, w.link as Link);/*/play*/
}

/** After a step, a 3D backend's result, rounded to fixed-point, into the components of every dynamic body (see `advance`). */
function mirrorBodies(w: World, link: Link): void {
  const { world, kinds, seen, fixed, still } = link;
  for (let n = 0, ids = orderOf(link); n < ids.length; n++) {
    const id = ids[n];
    if (kinds.get(id) !== 'dynamic') continue;
    if (world.asleep(id)) {
      if (still.has(id)) continue;
      still.add(id);
    } else still.delete(id);
    let out = seen.get(id), fx = fixed.get(id);
    if (!out) seen.set(id, out = new Float64Array(13));
    if (!fx) fixed.set(id, fx = new Int32Array(13));
    world.read(id, out);
    fixedOf(out, fx);
    const p = w.get(id, 'pos')!, b = w.get(id, 'box')!, q = w.get(id, 'quat')!, v = w.get(id, 'vel')!;
    p.x = (fx[0] - ((b.w as number) >> 1)) | 0; p.y = (fx[1] - ((b.h as number) >> 1)) | 0; p.z = (fx[2] - ((b.d as number) >> 1)) | 0;
    q.x = fx[3]; q.y = fx[4]; q.z = fx[5]; q.w = fx[6];
    v.x = fx[7]; v.y = fx[8]; v.z = fx[9];
    q.sx = fx[10]; q.sy = fx[11]; q.sz = fx[12];
  }
}

/*block*/
// ---- 2D backends (`planar`): the bodies' state in one block, the components written column by column ----
//
// A planar backend hands over every dynamic body's state after a step in one float32 block (8 values a
// body). The mirror below writes it into the components' columns directly (src/store.ts): no call to the
// backend and no view for each body. What it wrote is kept per body in fixed-point (`fx`), so that before
// the next tick a body whose components no longer say that (a script wrote one) is put where they say.
// Only what a 2D body has is mirrored: x, y, its turn about z (quaternion z, w), vx, vy and its spin about z.
// Its z and the rest of its quaternion, speed and spin stay as they are (0 for the rest).

/** Where the mirror keeps each dynamic body: built again when the bodies change (`link.order`). */
export interface Plane {
  order: number[];
  ids: Int32Array; slots: Int32Array;
  /** What was last written into each body's components: pos x, pos y, quat z, quat w, vel x, vel y, quat sz. */
  fx: Int32Array;
  /** Whether `fx` holds it (0: the body is new here, or the world was put back from a saved state). */
  ok: Uint8Array;
  /** Asleep at the last read, so its components already say what it is. */
  asleep: Uint8Array;
}
const PF = 7;
const half2 = new Float64Array(2);
const Q_X = 0, Q_Y = 1, Q_Z = 2, Q_W = 3, Q_SX = 4, Q_SY = 5, Q_SZ = 6;
const fxOf = (x: number): number => {
  const r = Math.round(x * ONE);
  return (r > 2147483647 ? 2147483647 : r < -2147483647 ? -2147483647 : r) | 0;
};
/** quaternion z and w of the turn (cos c, sin s), w not below 0: sqrt and division only, the same bits everywhere. */
function halfOf(c: number, s: number): void {
  if (c >= 0) { const w = Math.sqrt((1 + c) / 2); half2[0] = s / (2 * w); half2[1] = w; }
  else { let z = Math.sqrt((1 - c) / 2); if (s < 0) z = -z; half2[0] = z; half2[1] = s / (2 * z); }
}

function planeOf(link: Link): Plane {
  const order = orderOf(link), had = link.plane;
  if (had && had.order === order) return had;
  const { kinds, world } = link;
  let n = 0;
  for (let i = 0; i < order.length; i++) if (kinds.get(order[i]) === 'dynamic') n++;
  const pl: Plane = { order, ids: new Int32Array(n), slots: new Int32Array(n), fx: new Int32Array(n * PF), ok: new Uint8Array(n), asleep: new Uint8Array(n) };
  // What the old one knew of a body that is still here is kept.
  const was = new Map<number, number>();
  if (had) for (let i = 0; i < had.ids.length; i++) was.set(had.ids[i], i);
  for (let i = 0, k = 0; i < order.length; i++) {
    const id = order[i];
    if (kinds.get(id) !== 'dynamic') continue;
    pl.ids[k] = id; pl.slots[k] = world.slot!(id);
    const j = was.get(id);
    if (had && j !== undefined && had.ok[j]) { pl.ok[k] = 1; pl.asleep[k] = had.asleep[j]; pl.fx.set(had.fx.subarray(j * PF, j * PF + PF), k * PF); }
    k++;
  }
  return link.plane = pl;
}

/** After a step: the block's state, in fixed-point, into the components of every body that moved or fell asleep. */
function mirrorPlane(w: World, link: Link): void {
  const pl = planeOf(link), { ids, slots, fx, ok, asleep } = pl;
  if (!ids.length) return;
  const blk = link.world.planarBlock!();
  const pT = w.comps.get('pos')!, bT = w.comps.get('box')!, qT = w.comps.get('quat')!, vT = w.comps.get('vel')!;
  const PX = pT.col(0) as Int32Array, PY = pT.col(1) as Int32Array, BW = bT.read(0) as Int32Array, BH = bT.read(1) as Int32Array;
  const QX = qT.col(Q_X) as Int32Array, QY = qT.col(Q_Y) as Int32Array, QZ = qT.col(Q_Z) as Int32Array, QW = qT.col(Q_W) as Int32Array;
  const SX = qT.col(Q_SX) as Int32Array, SY = qT.col(Q_SY) as Int32Array, SZ = qT.col(Q_SZ) as Int32Array;
  const VX = vT.col(0) as Int32Array, VY = vT.col(1) as Int32Array, VZ = vT.col(2) as Int32Array;
  const pRow = pT.row, bRow = bT.row, qRow = qT.row, vRow = vT.row;
  for (let i = 0; i < ids.length; i++) {
    const o = slots[i] * 8;
    if (blk[o + 7] === 0) {
      if (asleep[i] && ok[i]) continue;
      asleep[i] = 1;
    } else asleep[i] = 0;
    const id = ids[i], rp = pRow[id], rb = bRow[id], rq = qRow[id], rv = vRow[id], f = i * PF;
    halfOf(blk[o + 2], blk[o + 3]);
    const x = (fxOf(blk[o]) - (BW[rb] >> 1)) | 0, y = (fxOf(blk[o + 1]) - (BH[rb] >> 1)) | 0;
    const qz = fxOf(half2[0]), qw = fxOf(half2[1]), vx = fxOf(blk[o + 4]), vy = fxOf(blk[o + 5]), sz = fxOf(blk[o + 6] / DEG);
    PX[rp] = fx[f] = x; PY[rp] = fx[f + 1] = y;
    QX[rq] = 0; QY[rq] = 0; QZ[rq] = fx[f + 2] = qz; QW[rq] = fx[f + 3] = qw;
    VX[rv] = fx[f + 4] = vx; VY[rv] = fx[f + 5] = vy; VZ[rv] = 0;
    SX[rq] = 0; SY[rq] = 0; SZ[rq] = fx[f + 6] = sz;
    ok[i] = 1;
  }
}

/** Before the movers move: a body whose components no longer say what the mirror wrote is put where they say. */
function syncPlane(w: World, link: Link): void {
  const pl = planeOf(link), { ids, fx, ok } = pl, world = link.world;
  if (!ids.length) return;
  // Put back as the scene began (reset:), a body may have lost the mirrors it gained while running: it is at rest, unturned.
  // (Only after who has which component changed: `rescan`, asked once at the top of `sync`.)
  if (scanning) for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (!w.has(id, 'vel')) w.add(id, 'vel', { x: 0, y: 0, z: 0 });
    if (!w.has(id, 'quat')) w.add(id, 'quat', startQuat(w, id));
  }
  const pT = w.comps.get('pos')!, bT = w.comps.get('box')!, qT = w.comps.get('quat')!, vT = w.comps.get('vel')!;
  const PX = pT.read(0) as Int32Array, PY = pT.read(1) as Int32Array, PZ = pT.read(2) as Int32Array, BW = bT.read(0) as Int32Array, BH = bT.read(1) as Int32Array, BD = bT.read(2) as Int32Array;
  const QZ = qT.read(Q_Z) as Int32Array, QW = qT.read(Q_W) as Int32Array, SZ = qT.read(Q_SZ) as Int32Array, VX = vT.read(0) as Int32Array, VY = vT.read(1) as Int32Array;
  const pRow = pT.row, bRow = bT.row, qRow = qT.row, vRow = vT.row;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i], rp = pRow[id], rb = bRow[id], rq = qRow[id], rv = vRow[id], f = i * PF;
    if (!ok[i]) {
      // Not written by a mirror here yet: what the backend holds is what the components are compared with.
      world.read(id, scratch);
      fx[f] = (fxOf(scratch[0]) - (BW[rb] >> 1)) | 0; fx[f + 1] = (fxOf(scratch[1]) - (BH[rb] >> 1)) | 0;
      fx[f + 2] = fxOf(scratch[5]); fx[f + 3] = fxOf(scratch[6]);
      fx[f + 4] = fxOf(scratch[7]); fx[f + 5] = fxOf(scratch[8]); fx[f + 6] = fxOf(scratch[12] / DEG);
      ok[i] = 1;
    }
    const moved = PX[rp] !== fx[f] || PY[rp] !== fx[f + 1], turned = QZ[rq] !== fx[f + 2] || QW[rq] !== fx[f + 3];
    const sped = VX[rv] !== fx[f + 4] || VY[rv] !== fx[f + 5], spun = SZ[rq] !== fx[f + 6];
    if (!(moved || turned || sped || spun)) continue;
    const hw = BW[rb] >> 1, hh = BH[rb] >> 1, hd = BD[rb] >> 1;
    let rot: number[] | null = null;
    if (turned) {
      const qz = QZ[rq] / ONE, qw = QW[rq] / ONE, n = Math.sqrt(qz * qz + qw * qw);
      // A quaternion of length 0 is no direction at all: the body keeps the turn it has.
      if (n > 0) rot = [0, 0, qz / n, qw / n];
    }
    world.place(id,
      moved ? [(PX[rp] + hw) / ONE, (PY[rp] + hh) / ONE, (PZ[rp] + hd) / ONE] : null, rot,
      sped ? [VX[rv] / ONE, VY[rv] / ONE, 0] : null, spun ? [0, 0, (SZ[rq] / ONE) * DEG] : null);
    // Until the step after, what the components say is what the backend was told.
    fx[f] = PX[rp]; fx[f + 1] = PY[rp]; fx[f + 2] = QZ[rq]; fx[f + 3] = QW[rq]; fx[f + 4] = VX[rv]; fx[f + 5] = VY[rv]; fx[f + 6] = SZ[rq];
    pl.asleep[i] = 0;
  }
}

// ---- 3D backends with a state block (`spaceFixed`): as the 2D mirror above, every value of a 3D body ----
//
// After a step the backend hands over every dynamic body's state in one int32 block already in fixed-point (16 values
// a body: centre x, y, z, quaternion x, y, z, w, velocity x, y, z, spin x, y, z in degrees a second, then awake),
// rounded as `fixedOf` rounds a read. The mirror writes the components' columns directly. The block keeps each body's
// state between steps (one asleep is not written again), so before the next tick a body whose components no longer
// say what the block says (a script wrote one) is put where they say; the backend writes its slot again after the step.
const SS = 16;
/** Where the 3D mirror keeps each dynamic body: built again when the bodies change (`link.order`). */
interface Space {
  order: number[]; ids: Int32Array; slots: Int32Array; ok: Uint8Array; asleep: Uint8Array;
  /** The pos, box, quat and vel tables and what had been written through them (`writes`) when the mirror last wrote. */
  stamp?: unknown[];
}
const STAMPED = ['pos', 'box', 'quat', 'vel'];
function stampSpace(w: World, to: unknown[]): unknown[] {
  for (let i = 0; i < STAMPED.length; i++) { const t = w.comps.get(STAMPED[i]); to[2 * i] = t; to[2 * i + 1] = t?.writes ?? -1; }
  return to;
}
/** Nothing but the mirror wrote to a body's components since it last did: no script or tool (`writes`), no new or lost component (`rescan`), and nothing carried (src/kin.ts). */
function untouched(w: World, sp: Space): boolean {
  const had = sp.stamp;
  if (!had || scanning || w.comps.get('parent')?.n) return false;
  for (let i = 0; i < STAMPED.length; i++) { const t = w.comps.get(STAMPED[i]); if (had[2 * i] !== t || had[2 * i + 1] !== (t?.writes ?? -1)) return false; }
  return true;
}
function spaceOf(link: Link): Space {
  const order = orderOf(link), had = link.space as Space | undefined;
  if (had && had.order === order) return had;
  const { kinds, world } = link;
  let n = 0;
  for (let i = 0; i < order.length; i++) if (kinds.get(order[i]) === 'dynamic') n++;
  const sp: Space = { order, ids: new Int32Array(n), slots: new Int32Array(n), ok: new Uint8Array(n), asleep: new Uint8Array(n) };
  const was = new Map<number, number>();
  if (had) for (let i = 0; i < had.ids.length; i++) was.set(had.ids[i], i);
  for (let i = 0, k = 0; i < order.length; i++) {
    const id = order[i];
    if (kinds.get(id) !== 'dynamic') continue;
    sp.ids[k] = id; sp.slots[k] = world.slot!(id);
    const j = was.get(id);
    if (had && j !== undefined) { sp.ok[k] = had.ok[j]; sp.asleep[k] = had.asleep[j]; }
    k++;
  }
  return link.space = sp;
}

/** After a step: the block's state into the components of every body that moved or fell asleep. */
function mirrorSpace(w: World, link: Link): void {
  const sp = spaceOf(link), { ids, slots, ok, asleep } = sp;
  if (!ids.length) return;
  const x = link.world.spaceFixed!();
  const pT = w.comps.get('pos')!, bT = w.comps.get('box')!, qT = w.comps.get('quat')!, vT = w.comps.get('vel')!;
  const PX = pT.col(0) as Int32Array, PY = pT.col(1) as Int32Array, PZ = pT.col(2) as Int32Array;
  const BW = bT.read(0) as Int32Array, BH = bT.read(1) as Int32Array, BD = bT.read(2) as Int32Array;
  const QX = qT.col(Q_X) as Int32Array, QY = qT.col(Q_Y) as Int32Array, QZ = qT.col(Q_Z) as Int32Array, QW = qT.col(Q_W) as Int32Array;
  const SX = qT.col(Q_SX) as Int32Array, SY = qT.col(Q_SY) as Int32Array, SZ = qT.col(Q_SZ) as Int32Array;
  const VX = vT.col(0) as Int32Array, VY = vT.col(1) as Int32Array, VZ = vT.col(2) as Int32Array;
  const pRow = pT.row, bRow = bT.row, qRow = qT.row, vRow = vT.row;
  for (let i = 0; i < ids.length; i++) {
    const o = slots[i] * SS;
    if (x[o + 13] === 0) {
      if (asleep[i] && ok[i]) continue;
      asleep[i] = 1;
    } else asleep[i] = 0;
    const id = ids[i], rp = pRow[id], rb = bRow[id], rq = qRow[id], rv = vRow[id];
    PX[rp] = (x[o] - (BW[rb] >> 1)) | 0; PY[rp] = (x[o + 1] - (BH[rb] >> 1)) | 0; PZ[rp] = (x[o + 2] - (BD[rb] >> 1)) | 0;
    QX[rq] = x[o + 3]; QY[rq] = x[o + 4]; QZ[rq] = x[o + 5]; QW[rq] = x[o + 6];
    VX[rv] = x[o + 7]; VY[rv] = x[o + 8]; VZ[rv] = x[o + 9];
    SX[rq] = x[o + 10]; SY[rq] = x[o + 11]; SZ[rq] = x[o + 12];
    ok[i] = 1;
  }
  sp.stamp = stampSpace(w, sp.stamp ?? []);
}

/** Before the movers move: a body whose components no longer say what the block says is put where they say. */
function syncSpace(w: World, link: Link): void {
  const sp = spaceOf(link), { ids, slots } = sp, world = link.world;
  if (!ids.length) return;
  // Nothing wrote to the components since the mirror did: they say what the block says (the cache check looks anyway).
  const skip = untouched(w, sp);
  if (skip /*play*/&& !probe.check/*/play*/) return;
  // Put back as the scene began (reset:), a body may have lost the mirrors it gained while running: it is at rest, unturned.
  if (scanning) for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (!w.has(id, 'vel')) w.add(id, 'vel', { x: 0, y: 0, z: 0 });
    if (!w.has(id, 'quat')) w.add(id, 'quat', startQuat(w, id));
  }
  const x = world.spaceFixed!();
  const pT = w.comps.get('pos')!, bT = w.comps.get('box')!, qT = w.comps.get('quat')!, vT = w.comps.get('vel')!;
  const PX = pT.read(0) as Int32Array, PY = pT.read(1) as Int32Array, PZ = pT.read(2) as Int32Array;
  const BW = bT.read(0) as Int32Array, BH = bT.read(1) as Int32Array, BD = bT.read(2) as Int32Array;
  const QX = qT.read(Q_X) as Int32Array, QY = qT.read(Q_Y) as Int32Array, QZ = qT.read(Q_Z) as Int32Array, QW = qT.read(Q_W) as Int32Array;
  const SX = qT.read(Q_SX) as Int32Array, SY = qT.read(Q_SY) as Int32Array, SZ = qT.read(Q_SZ) as Int32Array;
  const VX = vT.read(0) as Int32Array, VY = vT.read(1) as Int32Array, VZ = vT.read(2) as Int32Array;
  const pRow = pT.row, bRow = bT.row, qRow = qT.row, vRow = vT.row;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i], rp = pRow[id], rb = bRow[id], rq = qRow[id], rv = vRow[id], o = slots[i] * SS;
    const hw = BW[rb] >> 1, hh = BH[rb] >> 1, hd = BD[rb] >> 1;
    const moved = PX[rp] !== ((x[o] - hw) | 0) || PY[rp] !== ((x[o + 1] - hh) | 0) || PZ[rp] !== ((x[o + 2] - hd) | 0);
    const turned = QX[rq] !== x[o + 3] || QY[rq] !== x[o + 4] || QZ[rq] !== x[o + 5] || QW[rq] !== x[o + 6];
    const sped = VX[rv] !== x[o + 7] || VY[rv] !== x[o + 8] || VZ[rv] !== x[o + 9];
    const spun = SX[rq] !== x[o + 10] || SY[rq] !== x[o + 11] || SZ[rq] !== x[o + 12];
    if (!(moved || turned || sped || spun)) continue;
    /*play*/if (skip) throw mirrorError(w, `${w.names[id]}'s components changed with nothing writing to them (the 3D mirror would have skipped it)`);/*/play*/
    let rot: number[] | null = null;
    if (turned) {
      const qx = QX[rq] / ONE, qy = QY[rq] / ONE, qz = QZ[rq] / ONE, qw = QW[rq] / ONE, n = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw);
      // A quaternion of length 0 is no direction at all: the body keeps the turn it has.
      if (n > 0) rot = [qx / n, qy / n, qz / n, qw / n];
    }
    world.place(id,
      moved ? [(PX[rp] + hw) / ONE, (PY[rp] + hh) / ONE, (PZ[rp] + hd) / ONE] : null, rot,
      sped ? [VX[rv] / ONE, VY[rv] / ONE, VZ[rv] / ONE] : null, spun ? [(SX[rq] / ONE) * DEG, (SY[rq] / ONE) * DEG, (SZ[rq] / ONE) * DEG] : null);
    // Written again by the backend after the step, and then into the components.
    sp.asleep[i] = 0;
  }
}
/*/block*/

/** Each joint's body's speed just before the step (x, y, z), while some joint may break. Filled and read within one tick: not saved. */
const before = new Map<number, Float64Array>();
const PRESSED = [0, 0, 0, 0];

/** Whether some joint in the backend says when it breaks. */
function breakable(w: World, link: Link): boolean {
  for (let n = 0, ids = tiedOf(link); n < ids.length; n++) if (w.get(ids[n], 'joint')?.break) return true;
  return false;
}

/**
 * Break the joints that held more than their `break` in the step just taken. The backend does not say
 * what a joint held, so it is worked out from the bodies, in floats the backend gave (the same bits on
 * every machine): what held a body is its mass times how its speed changed, less what gravity and
 * what touched it (contact pushes, not friction) did, plus what the joints tied to it held, since it
 * held those up too. Worked out from the free ends inwards; in a loop of joints, what goes round is
 * not added. A joint that breaks is removed, its component dropped, and its event emitted once.
 */
function snap(w: World, link: Link): void {
  const { world, joints } = link, ids = tiedOf(link), hz = w.hz;
  const load = new Map<number, number[]>(), waiting = new Map<number, number>();
  for (let n = 0; n < ids.length; n++) {
    const id = ids[n], v = before.get(id)!, m = world.mass(id);
    world.read(id, out);
    world.contacts(id, PRESSED);
    load.set(id, [
      m * ((out[7] - v[0]) * hz - w.gx / ONE) - PRESSED[0] * hz,
      m * ((out[8] - v[1]) * hz - w.gy / ONE) - PRESSED[1] * hz,
      m * ((out[9] - v[2]) * hz - w.gz / ONE) - PRESSED[2] * hz,
    ]);
  }
  for (let n = 0; n < ids.length; n++) {
    const to = joints.get(ids[n])!.to;
    if (to !== null && load.has(to)) waiting.set(to, (waiting.get(to) ?? 0) + 1);
  }
  const ready = ids.filter((id) => !waiting.get(id));
  for (let i = 0; i < ready.length; i++) {
    const id = ready[i], to = joints.get(id)!.to;
    if (to === null || !load.has(to)) continue;
    const mine = load.get(id)!, its = load.get(to)!;
    its[0] += mine[0]; its[1] += mine[1]; its[2] += mine[2];
    const left = waiting.get(to)! - 1;
    waiting.set(to, left);
    if (!left) ready.push(to);
  }
  for (let n = 0; n < ids.length; n++) {
    const id = ids[n], j = w.get(id, 'joint');
    if (!j?.break) continue;
    const f = load.get(id)!, most = (j.break as number) / ONE;
    if (f[0] * f[0] + f[1] * f[1] + f[2] * f[2] <= most * most) continue;
    const to = joints.get(id)!.to, event = j.event as string;
    world.removeJoint(id);
    joints.delete(id);
    link.tied = undefined;
    w.drop(id, 'joint');
    w.emit(event, w.names[id], to === null ? 'world' : w.names[to]);
  }
}

/** How fast, in units a second, a walker is moved out of what a wall holds against it: as Box3D parts what overlaps. */
const APART = 3;
/**
 * The mover `id` takes its share of what the bodies in `touched` gave it (see `advance`). Apart from
 * `advance`, which runs every tick: what is done only while something presses on a mover would, the
 * first time the engine saw it differ, send all of `advance` back to slower code for a long while.
 */
function pressed(w: World, world: Link['world'], id: number, touched: { key: number; j: number[] }[], nudge: (id: number, a: number, want: number) => number): void {
  const b = w.get(id, 'box')!, mine = num(b, 'w') * num(b, 'h') * num(b, 'd');
  // A mover without `body` (a lift, a plate that paces) does not fall: what holds it against gravity holds what lies on it
  // too, so nothing moves it along gravity. Sideways it gives way as any other.
  const hangs = !w.has(id, 'body'), walker = !!world.braced && !hangs;
  // One that paces keeps to its axis. (Pushed aside by a crate over the lip of a gap, a lift caught on the floor and never came through again.)
  const rail = hangs ? w.get(id, 'pace')?.axis : undefined;
  if (hangs) upOf(w);
  for (let i = 0; i < touched.length; i++) {
    const t = touched[i], its = world.mass(t.key), back = VEC, held = walker ? world.braced!(t.key) : undefined;
    back[0] = back[1] = back[2] = 0;
    // Nor does what lies on it drag it along by its friction.
    if (hangs && up && onTop(t)) continue;
    let moved = false;
    for (let a = 0; a < 3; a++) {
      if ((rail && rail !== 'xyz'[a]) || (hangs && (a === 0 ? w.gx : a === 1 ? w.gy : w.gz))) continue;
      let j = t.j[a], out = 0;
      // What a wall, or the floor under a ball that a walker goes over, presses into the body that it holds against the walker is no blow
      // of the body's: the backend drives a mover as if nothing could stop it, and the wall answers for all of that. It moves the walker out
      // of the body, and no more. (Given back to the ball as a blow it shot up through the walker at 20 units a second.)
      if (held && held[a] * j > 0) {
        const wall = Math.abs(held[a]) < Math.abs(j) ? held[a] : j, most = toFx(APART / w.hz);
        out = Math.max(-most, Math.min(most, toFx(wall / (mine + its) / w.hz)));
        j -= wall;
      }
      const want = toFx(j / (mine + its) / w.hz) + out;
      if (want === 0) continue;
      const went = nudge(id, a, want);
      if (went === 0) continue;
      back[a] = (j * its * went) / ((mine + its) * want);
      moved = true;
    }
    if (moved) world.push(t.key, back);
  }
}

/*play*/
// The cache check (sim.ts `probe.check`, BORROW 47) for what this file keeps of the backend.
const fresh = new Float64Array(13);
const mirrorError = (w: World, what: string): Error => new Error(`cache check failed at tick ${w.tick}: ${what}`);

/** What the last step read of each body (`seen`) is what the backend says now: nothing has moved it since. */
function checkSeen(w: World, link: Link): void {
  // A 2D backend's mirror: what it wrote of each body is what the backend holds now (nothing has moved it since).
  const pl = link.plane;
  if (pl && pl.order === link.order) for (let i = 0; i < pl.ids.length; i++) {
    if (!pl.ok[i]) continue;
    const id = pl.ids[i], b = w.get(id, 'box')!;
    link.world.read(id, fresh);
    const want = [(fxOf(fresh[0]) - ((b.w as number) >> 1)) | 0, (fxOf(fresh[1]) - ((b.h as number) >> 1)) | 0, fxOf(fresh[5]), fxOf(fresh[6]), fxOf(fresh[7]), fxOf(fresh[8]), fxOf(fresh[12] / DEG)];
    for (let k = 0; k < PF; k++) if (pl.fx[i * PF + k] !== want[k]) throw mirrorError(w, `what the 2D mirror wrote of ${w.names[id]} is not what the backend holds (value ${k}: ${pl.fx[i * PF + k]}, backend ${want[k]})`);
  }
  // A 3D block backend's block: what it holds of each body is what the backend holds now.
  const sp = link.space as Space | undefined;
  if (sp && sp.order === link.order && link.world.spaceFixed) {
    const x = link.world.spaceFixed(), want = new Int32Array(13);
    for (let i = 0; i < sp.ids.length; i++) {
      const id = sp.ids[i], o = sp.slots[i] * SS;
      link.world.read(id, fresh);
      fixedOf(fresh, want);
      for (let k = 0; k < 13; k++) if (x[o + k] !== want[k]) throw mirrorError(w, `the 3D block's ${w.names[id]} is not what the backend holds (value ${k}: ${x[o + k]}, backend ${want[k]})`);
    }
  }
  for (const [id, had] of link.seen) {
    if (link.kinds.get(id) !== 'dynamic') continue;
    link.world.read(id, fresh);
    for (let k = 0; k < 13; k++) if (fresh[k] !== had[k]) throw mirrorError(w, `the backend's ${w.names[id]} is no longer what the last step read of it (value ${k})`);
    const fx = link.fixed.get(id), want = fixedOf(had, new Int32Array(13));
    for (let k = 0; k < 13; k++) if (fx?.[k] !== want[k]) throw mirrorError(w, `what is kept of ${w.names[id]} in fixed-point is not its last read (value ${k})`);
  }
}

/** Where advance believes the backend has a mover is where it has it. */
function checkPlaced(w: World, link: Link, id: number, was: Float32Array): void {
  link.world.read(id, fresh);
  // One that creeps the backend lets fall asleep, and then moves only once it is sent faster than its sleeping speed (box2d, box3d): it trails by less than a thousandth.
  if (link.world.asleep(id)) return;
  for (let k = 0; k < 3; k++) if (fresh[k] !== was[k]) throw mirrorError(w, `the backend has ${w.names[id]} at ${fresh[k]} on axis ${k}, not ${was[k]} where the last tick sent it`);
}

/** After a step, every dynamic body's components are the backend's values rounded, those asleep and so not read again too. */
function checkMirror(w: World, link: Link): void {
  for (const [id, kind] of link.kinds) {
    if (kind !== 'dynamic') continue;
    link.world.read(id, fresh);
    const p = w.get(id, 'pos')!, b = w.get(id, 'box')!, q = w.get(id, 'quat')!, v = w.get(id, 'vel')!;
    // (No 2D backend's z is written back: it is held against the corner the body was described by, half its depth not cut to a whole number.)
    const want = [(toFx(fresh[0]) - ((b.w as number) >> 1)) | 0, (toFx(fresh[1]) - ((b.h as number) >> 1)) | 0, link.world.planar ? toFx(fresh[2] - num(b, 'd') / 2) : (toFx(fresh[2]) - ((b.d as number) >> 1)) | 0,
      toFx(fresh[3]), toFx(fresh[4]), toFx(fresh[5]), toFx(fresh[6]), toFx(fresh[7]), toFx(fresh[8]), toFx(fresh[9]),
      toFx(fresh[10] / DEG), toFx(fresh[11] / DEG), toFx(fresh[12] / DEG)];
    const have = [p.x, p.y, p.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z, q.sx, q.sy, q.sz];
    for (let k = 0; k < 13; k++) if (have[k] !== want[k]) throw mirrorError(w, `${w.names[id]}'s components are not the backend's (${link.still.has(id) ? 'asleep, not read' : 'read'}; value ${k}: ${have[k]}, backend ${want[k]})`);
  }
}
/*/play*/

