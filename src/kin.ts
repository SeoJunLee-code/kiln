// Parents: `parent to=NAME x y z` holds an entity's middle at (x, y, z) from the middle of NAME,
// in NAME's own axes, so that it goes and turns with NAME (a turret on a tank, a wheel on a cart,
// a lamp on a crane's arm). Chains are allowed: a parent is placed before what it carries.
//
// The child's pos is written by the engine every tick, after movers have moved and things have
// turned; the child's own turn, if it has one, is its `rot`, about its own middle, and when what
// carries it turns, its `quat` is set to that turn followed by its own. All of it is integer
// fixed-point, so it is the same on every machine.
import { ONE, isqrt, sinCos24 } from './fx.ts';
import { held } from './scene.ts';
import { kin } from './sim.ts';
import type { Vals, World } from './world.ts';

const PQ = [0, 0, 0, 0], OWN = [0, 0, 0, 0], V = [0, 0, 0], SC: [number, number] = [0, 0];
const ORDER: number[] = [], DEPTH: number[] = [];

/** The turn of `id` as a fixed-point quaternion, into `to`: its quat, else its rot about its axis. False when it has neither. */
export function turnOf(w: World, id: number, to: number[]): boolean {
  const q = w.get(id, 'quat');
  if (q) { to[0] = q.x as number; to[1] = q.y as number; to[2] = q.z as number; to[3] = q.w as number; return true; }
  const r = w.get(id, 'rot');
  if (!r) return false;
  rotQuat(r, to);
  return true;
}

/** A rot as a fixed-point quaternion, as the 3D view draws it: sin of half the angle on its axis, cos of it as w. */
function rotQuat(r: Vals, to: number[]): void {
  sinCos24((r.angle as number) >> 1, SC);
  to[0] = to[1] = to[2] = 0;
  to[r.axis === 'x' ? 0 : r.axis === 'y' ? 1 : 2] = Math.round(SC[0] / 256);
  to[3] = Math.round(SC[1] / 256);
}

/**
 * The vector `v` (fixed-point) turned by the quaternion `q`, into `out`. The matrix is worked
 * out at 2^16 as `round.ts` works out a turned box; every product is an integer below 2^53.
 */
export function turnVec(q: number[], v: number[], out: number[]): number[] {
  const x = q[0], y = q[1], z = q[2], c = q[3], n2 = x * x + y * y + z * z + c * c;
  const v0 = v[0], v1 = v[1], v2 = v[2];
  if (!n2) { out[0] = v0; out[1] = v1; out[2] = v2; return out; }
  const k = 131072 / n2;
  const r00 = ONE - Math.round((y * y + z * z) * k), r01 = Math.round((x * y - z * c) * k), r02 = Math.round((x * z + y * c) * k);
  const r10 = Math.round((x * y + z * c) * k), r11 = ONE - Math.round((x * x + z * z) * k), r12 = Math.round((y * z - x * c) * k);
  const r20 = Math.round((x * z - y * c) * k), r21 = Math.round((y * z + x * c) * k), r22 = ONE - Math.round((x * x + y * y) * k);
  out[0] = Math.round((r00 * v0 + r01 * v1 + r02 * v2) / ONE);
  out[1] = Math.round((r10 * v0 + r11 * v1 + r12 * v2) / ONE);
  out[2] = Math.round((r20 * v0 + r21 * v1 + r22 * v2) / ONE);
  return out;
}

/** a * b (b first, then a), back to unit length, into the quat component `q`. */
function compose(a: number[], b: number[], q: Vals): void {
  const ax = a[0], ay = a[1], az = a[2], aw = a[3], bx = b[0], by = b[1], bz = b[2], bw = b[3];
  // At 2^32; 2^-12 brings them to 2^20, whose squares add up well under 2^53.
  const px = Math.round((aw * bx + ax * bw + ay * bz - az * by) / 4096);
  const py = Math.round((aw * by - ax * bz + ay * bw + az * bx) / 4096);
  const pz = Math.round((aw * bz + ax * by - ay * bx + az * bw) / 4096);
  const pw = Math.round((aw * bw - ax * bx - ay * by - az * bz) / 4096);
  const len = isqrt(px * px + py * py + pz * pz + pw * pw);
  if (!len) return;
  const x = Math.round((px * ONE) / len), y = Math.round((py * ONE) / len), z = Math.round((pz * ONE) / len), v = Math.round((pw * ONE) / len);
  // `| 0`: never the float's negative zero.
  if (q.x !== x) q.x = x | 0;
  if (q.y !== y) q.y = y | 0;
  if (q.z !== z) q.z = z | 0;
  if (q.w !== v) q.w = v | 0;
}

/** How many carry `id` above its parent (0: its parent is carried by nothing), or -1 in a ring of parents. */
function depthOf(w: World, id: number, most: number): number {
  let d = 0;
  for (let at = id; d <= most; d++) {
    const p = w.ids.get(w.get(at, 'parent')!.to as string);
    if (p === undefined || !w.has(p, 'parent')) return d;
    at = p;
  }
  return -1;
}

/** Despawns each entity whose parent is gone (and so what it carried, in turn). */
export function orphans(w: World): void {
  const t = w.comps.get('parent');
  if (!t?.size) return;
  for (let gone = true; gone;) {
    gone = false;
    for (const id of w.query('parent')) if (!w.ids.has(w.get(id, 'parent')!.to as string)) { w.despawn(id); gone = true; }
  }
}

/** Puts every entity that has a parent where its parent holds it, parents first. `loading`: as a scene loads, when one whose parent is not there stays for `check` to tell of. */
export function carry(w: World, loading = 0): void {
  const t = w.comps.get('parent');
  if (!t?.size) return;
  if (!loading) orphans(w);
  const ids = w.query('parent');
  let n = 0, deep = false;
  for (let i = 0; i < ids.length; i++) {
    const d = depthOf(w, ids[i], ids.length);
    if (d < 0) continue;
    if (d) deep = true;
    ORDER[n] = ids[i]; DEPTH[ids[i]] = d; n++;
  }
  ORDER.length = n;
  // Parents first; of the same depth, by id: the same order on every machine.
  if (deep) ORDER.sort((a, b) => DEPTH[a] - DEPTH[b] || a - b);
  for (let i = 0; i < n; i++) {
    const id = ORDER[i], c: Vals = w.get(id, 'parent')!, pid = w.ids.get(c.to as string);
    const pp: Vals | undefined = pid === undefined ? undefined : w.get(pid, 'pos');
    if (!pp || pid === id) continue;
    const pb: Vals | undefined = w.get(pid!, 'box'), cb: Vals | undefined = w.get(id, 'box');
    V[0] = c.x as number; V[1] = c.y as number; V[2] = c.z as number;
    const turned = turnOf(w, pid!, PQ);
    if (turned) turnVec(PQ, V, V);
    // The middles doubled, so that an odd size halves exactly.
    const x = Math.floor((2 * (pp.x as number) + ((pb?.w as number) ?? 0) + 2 * V[0] - ((cb?.w as number) ?? 0)) / 2);
    const y = Math.floor((2 * (pp.y as number) + ((pb?.h as number) ?? 0) + 2 * V[1] - ((cb?.h as number) ?? 0)) / 2);
    const z = Math.floor((2 * (pp.z as number) + ((pb?.d as number) ?? 0) + 2 * V[2] - ((cb?.d as number) ?? 0)) / 2);
    const p: Vals | undefined = w.get(id, 'pos');
    if (!p) w.add(id, 'pos', { x, y, z });
    else {
      if (p.x !== x) p.x = x;
      if (p.y !== y) p.y = y;
      if (p.z !== z) p.z = z;
    }
    if (!turned) continue;
    // Its own turn after its parent's: its rot (a quat of its own is what this writes).
    const r = w.get(id, 'rot');
    if (r) rotQuat(r, OWN);
    else { OWN[0] = OWN[1] = OWN[2] = 0; OWN[3] = ONE; }
    compose(PQ, OWN, w.get(id, 'quat') ?? w.add(id, 'quat', { x: 0, y: 0, z: 0, w: ONE, sx: 0, sy: 0, sz: 0 }));
  }
}

kin.carry = carry;
kin.orphans = orphans;
held.carry = carry;
