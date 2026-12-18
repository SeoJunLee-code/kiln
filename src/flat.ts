// Rigid bodies of a 2D scene. The backend is a 3D one; here its bodies are kept on the x/y plane,
// moving along x and y and turning about z only. A part of its own: a build ships it only with a
// scene that has a physics backend and nothing with `eye` (src/build.ts); rigid.ts loads it, and
// its one hook (`shaped.at`) wraps the backend's world of a 2D scene in what is below.
//
// The backend's own locks are not enough: with moving along z and turning about x and y locked
// together, a contact has nothing to rub along z, and the backend then drops friction altogether
// (a crate slides on for ever, a ball does not roll). So turning about x and y is locked, and moving
// along z is not: instead every body reaches far along z, so that nothing meets anything across z
// (a deep overlap is pushed apart along x and y, not along z), and a box or a polygon weighs what
// its own depth makes it weigh. What a contact worked out a little askew still moves along z or
// turns out of the plane is put back after each step.
import { ONE, sinCos24 } from './fx.ts';
import type { BackendWorld, BodyDesc, Link } from './physics.ts';
import { shaped } from './rigid.ts';
import type { World } from './world.ts';

/** How far a body of a 2D scene reaches along z from its middle, each way. */
const DEEP = 512;

/**
 * A 2D scene: drawn in 2D (nothing has `eye`), no gravity along z, nothing but a rigid body turned
 * by a quaternion, and nothing that stands still or is a rigid body placed off z = 0. (Headless
 * tests of 3D physics without an eye stay 3D.) Asked again of a world put back from a saved state,
 * and the answer stays: in a 2D scene neither a body nor anything that stands still leaves z = 0.
 */
const isFlat = (w: World): boolean => !w.gz && !w.query('eye').length && w.query('quat').every((id) => w.has(id, 'rigid'))
  && w.query('pos').every((id) => !w.get(id, 'pos')!.z || (w.has(id, 'vel') && !w.has(id, 'rigid')));

/** The world the hook was last called with: the one whose bodies the backend is being given. */
let now: World;
const out = new Float64Array(13), SC: [number, number] = [0, 0];

/** A body as the backend gets it in a 2D scene. `key` is its entity (a cell of a tile map: below 0). */
function thick(key: number, d: BodyDesc): void {
  // A ball, capsule, cylinder or cone does not reach along z by its depth, and its weight does not change.
  if (d.hull || d.shape === 'box') {
    d.density *= d.half[2] / DEEP;
    d.half[2] = DEEP;
    for (const at of d.hull ?? []) for (let i = 2; i < at.length; i += 3) at[i] = at[i] < 0 ? -DEEP : DEEP;
  }
  if (d.kind !== 'dynamic') return;
  d.flat = true;
  turned(key, d);
}

function turned(key: number, d: BodyDesc): void {
  // A body that starts unturned by its quaternion starts turned as its `rot` says (about z: the only turn there is in 2D).
  const r = now.get(key, 'rot');
  if (r && r.axis === 'z' && !d.rot[2]) {
    const [s, c] = sinCos24((r.angle as number) >> 1, SC);
    d.rot = [0, 0, s / 16777216, c / 16777216];
  }
}

/** After a step: every rigid body that went along z at all, or turned out of the plane, is put back. */
function fix(world: BackendWorld, link: Link): void {
  for (const [id, kind] of link.kinds) {
    if (kind !== 'dynamic' || world.asleep(id)) continue;
    world.read(id, out);
    // Where it stands along z: as placed, which the mirror of its `pos` keeps (32-bit, as the backend holds it).
    const p = now.get(id, 'pos')!, b = now.get(id, 'box')!, z = Math.fround(((p.z as number) + ((b.d as number) >> 1)) / ONE);
    if (out[2] === z && !out[3] && !out[4] && !out[9] && !out[10] && !out[11]) continue;
    const n = Math.sqrt(out[5] * out[5] + out[6] * out[6]);
    world.place(id, [out[0], out[1], z], [0, 0, out[5] / n, out[6] / n], [out[7], out[8], 0], [0, 0, out[12]]);
  }
}

shaped.at = (w, link) => {
  now = w;
  if (link.flat !== undefined || !(link.flat = isFlat(w))) return;
  const inner = link.world;
  // A 2D backend keeps its bodies on the plane itself: only the turn a body starts with is given here.
  if (inner.planar) {
    link.world = { ...inner, addBody(key, d) { if (d.kind === 'dynamic') turned(key, d); inner.addBody(key, d); } };
    return;
  }
  link.world = {
    ...inner,
    addBody(key, d) { thick(key, d); inner.addBody(key, d); },
    step() { inner.step(); fix(inner, link); },
  };
};
