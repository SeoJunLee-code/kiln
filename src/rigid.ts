// The work behind physics.ts: keeps the scene's entities and the backend's
// bodies and joints in step. Loaded with the first backend, so a game without rigid bodies
// does not carry it. This is the one place in the simulation where floats appear.
import { ONE, sinCos24 } from './fx.ts';
import type { Backend, BodyDesc, JointDesc, Link } from './physics.ts';
import { ask, find, round } from './sim.ts';
/*play*/import { probe } from './sim.ts';/*/play*/
import type { Comp, World } from './world.ts';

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
// Tile cells get keys below every entity id: map id and cell index packed into a negative number.
const cellKey = (map: number, index: number): number => -(map * 1048576 + index) - 1;
// Asked every tick, so each answer is kept until somebody gains or loses a component (`find`).
// A loop here may give or take one while it reads its list (a new body's vel and quat, an
// impulse once spent): the list in hand stays as it was until the same question is asked again.
const JOINTS = ask('joint'), BOXES = ask('pos', 'box'), MAPS = ask('tiles', 'pos'), FORCES = ask('force'), DRIVES = ask('drive'), IMPULSES = ask('impulse');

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
  const [s, c] = sinCos24((r.angle as number) >> 1, SC);
  const sin = s / 16777216;
  return put4(to, r.axis === 'x' ? sin : 0, r.axis === 'y' ? sin : 0, r.axis === 'z' ? sin : 0, c / 16777216);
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
 * Rigid bodies of a 2D scene, kept on the x/y plane: set by src/flat.ts, the part a build ships only
 * with such a scene. `on`: whether a world is one; `thick`: a body as the backend gets it there;
 * `fix`: a body put back on the plane after a step (its centre, turn, speed and spin as `read` gives them).
 */
export const plane: {
  on?: (w: World) => boolean;
  thick?: (d: BodyDesc) => void;
  fix?: (world: Link['world'], id: number, out: Float64Array, p: Comp, b: Comp) => void;
} = {};
/**
 * The shape of a body from its model (`rigid hull`, `rigid mesh`): set by src/shapes.ts, the part a build ships
 * only with a scene that has such a body (`models` loads it).
 */
export const shaped: { of?: (w: World, id: number, half: number[]) => { pts: number[]; tris: Uint32Array } | undefined } = {};

/**
 * Read the models a scene's rigid bodies take their shape from (for loadBackend), beside the scene
 * `file`; `read` is given each name as the scene writes it, and by default reads from disk. In the
 * player, which hands over only the scene's name, the scene is read from its game/ folder (web/player.ts,
 * src/serve.ts) and the models beside it.
 */
export async function models(file: string, text?: string, read?: (path: string) => Promise<Uint8Array>): Promise<void> {
  if (!text && typeof document === 'object') {
    const at = new URL(file, new URL('game/', location.href)), get = async (url: URL): Promise<Response> => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${r.status}`);
      return r;
    };
    try { text = await (await get(at)).text(); } catch { return; }
    read ??= async (path) => new Uint8Array(await (await get(new URL(path, at))).arrayBuffer());
  }
  // The part that reads them only for a scene that has such a body: a build ships it only then.
  if (text && /^\s+rigid\s+(shape=)?(hull|mesh)(\s|$)/m.test(text)) await (await import('./shapes.ts')).loadShapes(text, file, read);
  // The part for 2D only for a scene drawn in 2D; headless always, so that every way of running a scene runs it alike.
  if (typeof document !== 'object' || (text && !/^\s+eye(\s|$)/m.test(text))) await import('./flat.ts');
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
    damp: num(r, 'damp'), spinDamp: num(r, 'spin'), ccd: !!r?.ccd,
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

/** Where a joint's two ends are, in each body's own space, from where the bodies are now. */
function jointDesc(w: World, id: number, to: number | null): JointDesc {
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
  return {
    kind, a: id, b: to,
    anchorA: local(a.rot, endA.map((x, i) => x - a.at[i])),
    anchorB: local(b.rot, endB.map((x, i) => x - b.at[i])),
    frameA: mul(inverse(a.rot), axis), frameB: mul(inverse(b.rot), axis),
    // Math.sqrt, not hypot: it rounds the same way everywhere.
    length: num(j, 'length') || Math.sqrt(dx * dx + dy * dy + dz * dz),
    stiff: num(j, 'stiff'), damp: num(j, 'damp'),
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
    if (!tie) {
      world.addJoint(id, jointDesc(w, id, to));
      joints.set(id, tie = { made: MADE.map((k) => j[k]), drive: [0, 0, 0, 0], to });
      link.tied = undefined;
    }
    if (!same(tie.drive, j, DRIVE) && (j.kind === 'hinge' || j.kind === 'slider')) {
      const k = j.kind === 'hinge' ? DEG : 1;
      world.driveJoint(id, num(j, 'min') * k, num(j, 'max') * k, num(j, 'motor') * k, num(j, 'power'));
      // A new tie, not this one changed: a saved link holds the ties it had.
      joints.set(id, { made: tie.made, drive: DRIVE.map((k) => j[k]), to });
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
// What is handed to the backend each tick is written into these: it reads them at once and keeps nothing.
const HALF = [0, 0, 0], WIDE = [0, 0, 0], AT = [0, 0, 0], DIR = [0, 0, 0], VEC = [0, 0, 0], SPOT = [0, 0, 0], TURN = [0, 0, 0, 1];

/**
 * Bring the backend's bodies in line with the scene's entities: called by `step` before the
 * fixed-point movers move, so that they can ask where the rigid bodies are.
 */
export function sync(w: World, backend: Backend | null): void {
  let link = w.link as Link | undefined;
  if (!link) {
    w.link = link = { world: backend!.create([w.gx / ONE, w.gy / ONE, w.gz / ONE], 1 / w.hz), kinds: new Map(), maps: new Set(), joints: new Map(), seen: new Map(), fixed: new Map(), still: new Set(), placed: new Map(), held: new Map(), order: undefined, tied: undefined };
  }
  const { world, kinds, maps, joints, seen, fixed, still, placed, held } = link;
  // A scene drawn in 2D keeps its bodies on the x/y plane, turning about z only (src/flat.ts says which is one).
  link.flat ??= !!plane.on?.(w);

  // Bodies follow entities: gone or changed ones leave, new ones enter, always in id order.
  for (let n = 0, ids = orderOf(link); n < ids.length; n++) {
    const id = ids[n], kind = kinds.get(id);
    if (w.names[id] == null || !w.has(id, 'pos') || !w.has(id, 'box') || kindOf(w, id) !== kind) {
      world.removeBody(id); kinds.delete(id); seen.delete(id); fixed.delete(id); still.delete(id); placed.delete(id); held.delete(id);
      link.order = undefined;
      // The backend let go of the joints that held it.
      for (const [owner, tie] of joints) if (owner === id || tie.to === id) { joints.delete(owner); link.tied = undefined; }
    }
  }
  // A rigid body's components mirror the backend. Where one no longer says what the backend
  // says, something (a script, usually) wrote to it since the last step, and the body follows:
  // that is how a body is put somewhere or given a speed. Parts nobody wrote keep their exact value.
  /*play*/if (probe.check) checkSeen(w, link);/*/play*/
  for (let n = 0, ids = orderOf(link); n < ids.length; n++) {
    const id = ids[n];
    if (kinds.get(id) !== 'dynamic') continue;
    // Nothing has touched the backend since the last step wrote the mirror, so what it read then still holds;
    // compared in fixed-point, as it was written into the components then.
    let fx = fixed.get(id);
    if (!fx) { world.read(id, scratch); fx = fixedOf(scratch, scratchFx); }
    // Put back as the scene began (reset:), a body may have lost the mirrors it gained while running: it is at rest, unturned.
    if (!w.has(id, 'vel')) w.add(id, 'vel', { x: 0, y: 0, z: 0 });
    if (!w.has(id, 'quat')) w.add(id, 'quat', { x: 0, y: 0, z: 0, w: ONE, sx: 0, sy: 0, sz: 0 });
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
  for (let n = 0, ids = find(w, BOXES); n < ids.length; n++) {
    const id = ids[n], kind = kindOf(w, id);
    if (!kind || kinds.has(id)) continue;
    if (kind === 'dynamic') {
      // A rigid body's motion is mirrored into these, so they have to exist.
      if (!w.has(id, 'vel')) w.add(id, 'vel', { x: 0, y: 0, z: 0 });
      // It starts turned as its `rot` says, and from then on its turn is the backend's.
      if (!w.has(id, 'quat')) { const t = turnOf(w, id, TURN); w.add(id, 'quat', { x: toFx(t[0]), y: toFx(t[1]), z: toFx(t[2]), w: toFx(t[3]), sx: 0, sy: 0, sz: 0 }); }
    }
    const d = describe(w, id, kind);
    if (link.flat) plane.thick!(d);
    world.addBody(id, d);
    kinds.set(id, kind);
    link.order = undefined;
  }
  for (let n = 0, ids = find(w, MAPS); n < ids.length; n++) {
    const m = ids[n];
    if (maps.has(m)) continue;
    maps.add(m);
    addTiles(w, world, m, link.flat);
  }
  jointSync(w, link);
}

/**
 * A wall in the backend for each solid cell of tile map `m`. Apart from `sync`: a function made
 * inside it that used its names would make it keep them in an object of their own at every call.
 */
function addTiles(w: World, world: Link['world'], m: number, deep?: boolean): void {
  const t = w.get(m, 'tiles')!, p = w.get(m, 'pos')!, size = num(t, 'size'), depth = num(t, 'depth'), flat = t.plane === 'xz';
  (t.rows as string).split('\n').forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      if (!(t.solid as string).includes(row[c])) continue;
      const x = num(p, 'x') + (c + 0.5) * size;
      const d: BodyDesc = {
        kind: 'fixed', shape: 'box', rot: [0, 0, 0, 1], vel: [0, 0, 0], spin: [0, 0, 0], density: 1, bounce: 0, friction: 0.5,
        half: flat ? [size / 2, depth / 2, size / 2] : [size / 2, size / 2, depth / 2],
        at: flat ? [x, num(p, 'y') + depth / 2, num(p, 'z') + (r + 0.5) * size] : [x, num(p, 'y') + (r + 0.5) * size, num(p, 'z') + depth / 2],
      };
      if (deep) plane.thick!(d);
      world.addBody(cellKey(m, r * 4096 + c), d);
    }
  });
}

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

/**
 * A mover's box (corner `cur`, `size`) wants to go `want` along axis `a`, all in fixed-point;
 * `pace` is what it would cover this tick with nothing in its way. If a rigid body is in the
 * way, returns how far it can go instead and which entity stopped it, and gives that body a
 * shove: the two meet like lumps of clay (the body ends up no faster than the mover),
 * weighted by their masses, the mover's being its box volume.
 */
export function sweep(w: World, cur: number[], size: number[], a: number, want: number, pace: number): { go: number; id: number } | null {
  const { world } = w.link as Link;
  const sign = want > 0 ? 1 : -1, half = [size[0] / ONE / 2, size[1] / ONE / 2, size[2] / ONE / 2];
  const from = [cur[0] / ONE + half[0], cur[1] / ONE + half[1], cur[2] / ONE + half[2]], dir = AXES[a].map((x) => x * sign);
  let hit = world.cast(half, from, dir, (want * sign) / ONE);
  // Touching at once, within the gap, or level with the box along its way and against its side: the body may be
  // beside the box rather than ahead (the mover stood pressed to it, then went along it; or it rises
  // past the side of a crate it walked up to). A cast that starts flush with a body's side can meet
  // it some way along. Asked again a hair thinner across its way, a body beside it is not met, and
  // the mover slides along it.
  if (hit && (hit.dist < SKIN / 2 / ONE || beside(w, hit.key, a, from, half))) {
    const thin = [half[0], half[1], half[2]];
    for (let k = 0; k < 3; k++) if (k !== a) thin[k] = Math.max(thin[k] / 2, thin[k] - LEEWAY);
    hit = world.cast(thin, from, dir, (want * sign) / ONE);
  }
  if (!hit) return null;
  // The mover stops a hair short of the body. A solver lets a pressed body give a little
  // (into a wall, say) and spring back; a mover that followed it all the way would end up inside it.
  const go = Math.max(0, Math.floor(hit.dist * ONE) - SKIN);
  if (go >= want * sign) return null;
  world.read(hit.key, out);
  const closing = ((pace * w.hz) / ONE - out[7 + a]) * sign;
  // A mover that is only being moved aside (pace 0) does not strike what it comes up against.
  if (pace !== 0 && closing > 0) {
    const mine = half[0] * half[1] * half[2] * 8, its = world.mass(hit.key);
    world.push(hit.key, AXES[a].map((x) => (x * sign * closing * mine * its) / (mine + its)));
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
  for (let n = 0, ids = orderOf(link); n < ids.length; n++) {
    const id = ids[n];
    if (kinds.get(id) !== 'kinematic') continue;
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
      if (+(dx !== 0) + +(dy !== 0) + +(dz !== 0) > 1) {
        VEC[0] = was[0]; VEC[1] = was[1]; VEC[2] = was[2]; DIR[0] = dx / len; DIR[1] = dy / len; DIR[2] = dz / len;
        // Cast a contact's reach wider: a line that passes a body closer than that still strikes it in the
        // backend (its contacts reach across a small gap), and a crate held to a wall is squeezed out.
        WIDE[0] = half[0] + REACH; WIDE[1] = half[1] + REACH; WIDE[2] = half[2] + REACH;
        put = !!world.cast(WIDE, VEC, DIR, len);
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
    const along = (w.on('right', pl) ? 1 : 0) - (w.on('left', pl) ? 1 : 0), across = (w.on('down', pl) ? 1 : 0) - (w.on('up', pl) ? 1 : 0);
    if (!along && !across) continue;
    const top = d.top as number, flat = d.plane !== 'xy', f = num(d, 'power') / w.hz;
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
  const weighing = breakable(w, link);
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
  /*play*/probe.at?.('solver');/*/play*/
  if (weighing) snap(w, link);

  // Bodies move the movers they ran into. To the backend a mover has no mass to speak of: it
  // is a wall that walks, and a body that hits it loses all its speed towards it. Here the
  // mover takes its share of that blow, as if it weighed its box's volume, and is moved by
  // what the share amounts to in one tick; the body gets back what the mover did not take.
  // A mover that cannot give way (its back to a wall, its feet on the floor) takes nothing,
  // and the blow stays what the backend made of it.
  for (let n = 0, ids = orderOf(link); n < ids.length; n++) {
    const id = ids[n];
    if (kinds.get(id) !== 'kinematic' || w.has(id, 'solid') || !w.has(id, 'vel')) continue;
    const touched = world.touching(id);
    if (touched.length) pressed(w, world, id, touched, nudge);
  }

  // The backend's result, rounded to fixed-point, becomes what the rest of the engine sees.
  // A body asleep now and at the last read has not moved since (whatever moves it wakes it
  // first), so its mirror already holds this and one question replaces four reads and the writing back.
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
    const p = w.get(id, 'pos')!, b = w.get(id, 'box')!, q = w.get(id, 'quat')!, v = w.get(id, 'vel')!;
    if (link.flat) plane.fix!(world, id, out, p, b);
    fixedOf(out, fx);
    p.x = (fx[0] - ((b.w as number) >> 1)) | 0; p.y = (fx[1] - ((b.h as number) >> 1)) | 0; p.z = (fx[2] - ((b.d as number) >> 1)) | 0;
    q.x = fx[3]; q.y = fx[4]; q.z = fx[5]; q.w = fx[6];
    v.x = fx[7]; v.y = fx[8]; v.z = fx[9];
    q.sx = fx[10]; q.sy = fx[11]; q.sz = fx[12];
  }
  /*play*/if (probe.check) checkMirror(w, w.link as Link);/*/play*/
}

/** Each joint's body's speed just before the step (x, y, z), while some joint may break. Filled and read within one tick: not saved. */
const before = new Map<number, Float64Array>();
const PRESSED = [0, 0, 0];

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

/**
 * The mover `id` takes its share of what the bodies in `touched` gave it (see `advance`). Apart from
 * `advance`, which runs every tick: what is done only while something presses on a mover would, the
 * first time the engine saw it differ, send all of `advance` back to slower code for a long while.
 */
function pressed(w: World, world: Link['world'], id: number, touched: { key: number; j: number[] }[], nudge: (id: number, a: number, want: number) => number): void {
  const b = w.get(id, 'box')!, mine = num(b, 'w') * num(b, 'h') * num(b, 'd');
  for (let i = 0; i < touched.length; i++) {
    const t = touched[i], its = world.mass(t.key), back = VEC;
    back[0] = back[1] = back[2] = 0;
    let moved = false;
    for (let a = 0; a < 3; a++) {
      const want = toFx(t.j[a] / (mine + its) / w.hz);
      if (want === 0) continue;
      const went = nudge(id, a, want);
      if (went === 0) continue;
      back[a] = (t.j[a] * its * went) / ((mine + its) * want);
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
  for (let k = 0; k < 3; k++) if (fresh[k] !== was[k]) throw mirrorError(w, `the backend has ${w.names[id]} at ${fresh[k]} on axis ${k}, not ${was[k]} where the last tick sent it`);
}

/** After a step, every dynamic body's components are the backend's values rounded, those asleep and so not read again too. */
function checkMirror(w: World, link: Link): void {
  for (const [id, kind] of link.kinds) {
    if (kind !== 'dynamic') continue;
    link.world.read(id, fresh);
    const p = w.get(id, 'pos')!, b = w.get(id, 'box')!, q = w.get(id, 'quat')!, v = w.get(id, 'vel')!;
    const want = [(toFx(fresh[0]) - ((b.w as number) >> 1)) | 0, (toFx(fresh[1]) - ((b.h as number) >> 1)) | 0, (toFx(fresh[2]) - ((b.d as number) >> 1)) | 0,
      toFx(fresh[3]), toFx(fresh[4]), toFx(fresh[5]), toFx(fresh[6]), toFx(fresh[7]), toFx(fresh[8]), toFx(fresh[9]),
      toFx(fresh[10] / DEG), toFx(fresh[11] / DEG), toFx(fresh[12] / DEG)];
    const have = [p.x, p.y, p.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z, q.sx, q.sy, q.sz];
    for (let k = 0; k < 13; k++) if (have[k] !== want[k]) throw mirrorError(w, `${w.names[id]}'s components are not the backend's (${link.still.has(id) ? 'asleep, not read' : 'read'}; value ${k}: ${have[k]}, backend ${want[k]})`);
  }
}
/*/play*/

