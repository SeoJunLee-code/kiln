// Rigid bodies of a 2D scene. The backend is a 3D one; here its bodies are kept on the x/y plane,
// moving along x and y and turning about z only. A part of its own: a build ships it only with a
// scene that has a physics backend and nothing with `eye` (src/build.ts), and rigid.ts loads it.
//
// The backend's own locks are not enough: with moving along z and turning about x and y locked
// together, a contact has nothing to rub along z, and the backend then drops friction altogether
// (a crate slides on for ever). So turning about x and y is locked, and moving along z is not:
// instead every body reaches far along z, so that nothing meets anything across z (a deep
// overlap is pushed apart along x and y, not along z), and a box or a polygon weighs what its
// own depth makes it weigh. What a contact worked out a little askew still moves along z or turns
// out of the plane is put back after each step.
import { ONE } from './fx.ts';
import { plane } from './rigid.ts';

/** How far a body of a 2D scene reaches along z from its middle, each way. */
const DEEP = 512;

/**
 * A 2D scene: drawn in 2D (nothing has `eye`), no gravity along z, nothing placed off z = 0 and
 * nothing but a rigid body turned by a quaternion. (Headless tests of 3D physics without an eye stay 3D.)
 */
plane.on = (w) => !w.gz && !w.query('eye').length && w.query('quat').every((id) => w.has(id, 'rigid')) && w.query('pos').every((id) => !w.get(id, 'pos')!.z);

plane.thick = (d) => {
  // A ball, capsule, cylinder or cone does not reach along z by its depth, and its weight does not change.
  if (d.hull || d.shape === 'box') {
    d.density *= d.half[2] / DEEP;
    d.half[2] = DEEP;
    for (const at of d.hull ?? []) for (let i = 2; i < at.length; i += 3) at[i] = at[i] < 0 ? -DEEP : DEEP;
  }
  if (d.kind === 'dynamic') d.flat = true;
};

plane.fix = (world, id, out, p, b) => {
  // Where it stands along z: as placed, which the mirror of its `pos` keeps (32-bit, as the backend holds it).
  const z = Math.fround(((p.z as number) + ((b.d as number) >> 1)) / ONE);
  if (out[2] === z && !out[3] && !out[4] && !out[9] && !out[10] && !out[11]) return;
  const n = Math.sqrt(out[5] * out[5] + out[6] * out[6]);
  out[2] = z; out[3] = out[4] = out[9] = out[10] = out[11] = 0; out[5] = Math.fround(out[5] / n); out[6] = Math.fround(out[6] / n);
  world.place(id, [out[0], out[1], z], [0, 0, out[5], out[6]], [out[7], out[8], 0], [0, 0, out[12]]);
};

