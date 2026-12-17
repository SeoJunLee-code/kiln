// Outlines that are not boxes. `round`: the circle inside the entity's box (on a box that is not
// square, a capsule). `poly`: the
// polygon its corners name, or (`poly turned`) the box as its `rot` or its `quat` turns it.
// For blocking and for overlap. A circle and named corners lie in x and y; a box turned by
// `rot` lies across the axis it is turned about, one turned by `quat` any way at all.
//
// A part of its own: loaded when a game has something round or a poly, others do not carry it.
// Whole numbers only. Lengths are doubled so that a centre is a whole number too, and a
// root is rounded up, so the same sums give the same stop on every machine. (A box turned by
// `quat` is worked out with sums, products and quotients of whole numbers that may outgrow
// 2^53: those round the same way on every machine too, and its stops keep a unit clear.)
import { fdiv, isqrt, parseFx, sinCos24, tickShare } from './fx.ts';
import { schemaOf } from './store.ts';
import { ask, find, now, reach, reindex, round, spinQuat, stopped } from './sim.ts';
import type { Block } from './sim.ts';
import type { Comp, World } from './world.ts';

const P = ['x', 'y', 'z'], S = ['w', 'h', 'd'];
// A place's or a size's value along axis `i`, read by name: in a loop that runs every tick, `p[P[i]]` (a keyed
// load) makes a new number each time where the field has held a number that is no small integer.
const at = (p: Comp, i: number): number => (i === 0 ? p.x : i === 1 ? p.y : p.z) as number;
const side = (b: Comp, i: number): number => (i === 0 ? b.w : i === 1 ? b.h : b.d) as number;

/** The least whole number whose square is not under `n`. */
const rootUp = (n: number): number => { const r = isqrt(n); return r * r < n ? r + 1 : r; };

/**
 * What the last stop that cut a move short met: the way from it to the mover, along the
 * move and across it, and how long that is. `turn` and `slide` read it.
 */
const N = [0, 0, 1];
/** Whether that stop was against an outline, and the axis that lies across the move in the outline's plane. */
let bent = false, across = 1;
/** The same, kept by `turn` for the `slide` that follows it: other sweeps come between the two. */
const KEPT = [0, 0, 1];
let keptAcross = 1, live = false;

const cut = new Map<string, number[]>();

/**
 * The corners a `poly` names (x,y pairs from the entity's pos), doubled, and going round the
 * way that has the outside of a side from a to b at (b.y - a.y, a.x - b.x). Empty when
 * the text does not name three corners or more.
 */
export function corners(pts: string): number[] {
  let c = cut.get(pts);
  if (c) return c;
  const read = pts.split(',').map((t) => parseFx(t));
  c = [];
  if (read.length >= 6 && read.length % 2 === 0 && !read.includes(null)) {
    let area = 0;
    for (let i = 0; i < read.length; i += 2) {
      const j = (i + 2) % read.length;
      area += read[i]! * read[j + 1]! - read[j]! * read[i + 1]!;
    }
    for (let i = 0; i < read.length; i += 2) {
      const k = area < 0 ? read.length - 2 - i : i;
      c.push(2 * read[k]!, 2 * read[k + 1]!);
    }
  }
  if (cut.size > 4096) cut.clear();
  cut.set(pts, c);
  return c;
}

// A polygon that bends inwards is met as pieces that do not. `whole`: the pieces of a ring of
// corners. `cuts`: for a piece, which of its sides are cuts across the polygon and not sides of it.
const whole = new WeakMap<number[], number[][]>(), cuts = new WeakMap<number[], boolean[]>();

/**
 * The convex pieces of the polygon `c` (itself, alone, when it bends nowhere inwards). A piece
 * is cut off from a corner: that corner and as many of those after it as still make a convex
 * outline with nothing else of the polygon in it. Begun at a corner that bends inwards, so
 * the cut takes that bend away.
 */
function pieces(c: number[]): number[][] {
  return whole.get(c) ?? cutUp(c);
}

/** Cuts `c` into its pieces and keeps them. Apart from `pieces`, so that asking again allocates nothing. */
function cutUp(c: number[]): number[][] {
  const out: number[][] = [];
  whole.set(c, out);
  // Which way the outline turns at j, coming from i and going on to k: over 0 is a corner that sticks out.
  const at = (i: number, j: number, k: number): number => (c[2 * j] - c[2 * i]) * (c[2 * k + 1] - c[2 * j + 1]) - (c[2 * j + 1] - c[2 * i + 1]) * (c[2 * k] - c[2 * j]);
  let ring = [...Array(c.length / 2).keys()], cut = ring.map(() => false);
  const piece = (ids: number[], inner: boolean[]): void => {
    const p: number[] = [];
    for (const i of ids) p.push(c[2 * i], c[2 * i + 1]);
    out.push(p);
    cuts.set(p, inner);
  };
  for (;;) {
    const m = ring.length;
    let bend = -1;
    for (let i = 0; i < m && bend < 0; i++) if (at(ring[(i + m - 1) % m], ring[i], ring[(i + 1) % m]) < 0) bend = i;
    if (bend < 0 || m < 4) break;
    let n = 2, i0 = bend;
    for (let s = 0; s < m && n < 3; s++) {
      i0 = (bend + s) % m;
      const a = ring[i0];
      for (n = 2; n < m - 1; n++) {
        const u = ring[(i0 + n - 1) % m], v = ring[(i0 + n) % m];
        if (!(at(ring[(i0 + n - 2) % m], u, v) > 0 && at(u, v, a) > 0 && at(v, a, ring[(i0 + 1) % m]) > 0)) break;
        let clear = true;
        for (let q = 0; q < m && clear; q++) {
          const p = ring[q];
          clear = p === a || p === u || p === v || at(a, u, p) < 0 || at(u, v, p) < 0 || at(v, a, p) < 0;
        }
        if (!clear) break;
      }
    }
    // An outline that crosses itself has no such piece: what is left goes as it is.
    if (n < 3) break;
    const ids: number[] = [], inner: boolean[] = [], left: number[] = [], kept: boolean[] = [];
    for (let j = 0; j < m; j++) {
      const k = (i0 + j) % m;
      if (j < n) { ids.push(ring[k]); inner.push(j === n - 1 || cut[k]); }
      if (!j || j >= n - 1) { left.push(ring[k]); kept.push(!j || cut[k]); }
    }
    piece(ids, inner);
    ring = left; cut = kept;
  }
  if (out.length) piece(ring, cut);
  else out.push(c);
  return out;
}

// The box of an entity as its `rot` turns it: the two axes it lies in, its corners (doubled, from
// the corner of the box that holds them), and that box.
let pu = 0, pv = 1;
const TURNED = [0, 0, 0, 0, 0, 0, 0, 0], HOLD = [0, 0, 0, 0];
// The same corners for a mover that stands turned, while TURNED has those of what is in its way.
const MT = [0, 0, 0, 0, 0, 0, 0, 0];
const SC: [number, number] = [0, 0];
whole.set(TURNED, [TURNED]);

// A box that a `rot` or `quat` turns is met as turned (2026-12-16, as Godot turns a shape with its node): what stands
// still or is carried, solid or not, goes as if it said `poly turned`. One that moves by itself (vel: a mover, a car, a
// walker that faces its way) and a rigid body keep their box unless they say it.
const TURNED_POLY: Comp = { pts: 'turned' };
/** The `poly` of `id`, or `poly turned` for a turned box as above. */
function polyOf(w: World, id: number): Comp | undefined {
  const p = w.comps.get('poly')?.get(id);
  return p ?? (!w.has(id, 'round') && !w.has(id, 'vel') && !w.has(id, 'rigid') && (w.has(id, 'rot') || w.has(id, 'quat')) ? TURNED_POLY : undefined);
}
whole.set(MT, [MT]);

/**
 * Fills the above for an entity whose `poly` says `turned` (its corners into `c`). False when it stands as its box: no
 * `rot`, or one at 0, or (unless `loose`: for overlap, and for a mover's own outline) not a solid.
 */
function turnedBox(w: World, id: number, loose?: boolean, c = TURNED): boolean {
  const rot = w.get(id, 'rot');
  if (!rot || !rot.angle || !(loose || w.has(id, 'solid'))) return false;
  const p = w.get(id, 'pos')!, b = w.get(id, 'box')!, k = rot.axis === 'x' ? 0 : rot.axis === 'y' ? 1 : 2;
  pu = (k + 1) % 3; pv = (k + 2) % 3;
  sinCos24(rot.angle as number, SC);
  const su = b[S[pu]] as number, sv = b[S[pv]] as number, cu = 2 * (p[P[pu]] as number) + su, cv = 2 * (p[P[pv]] as number) + sv;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < 4; i++) {
    // From the middle, going round as `corners` does.
    const x = i === 1 || i === 2 ? su : -su, y = i > 1 ? sv : -sv;
    const tx = cu + Math.round((x * SC[1] - y * SC[0]) / 16777216), ty = cv + Math.round((x * SC[0] + y * SC[1]) / 16777216);
    c[2 * i] = tx; c[2 * i + 1] = ty;
    if (tx < u0) u0 = tx;
    if (tx > u1) u1 = tx;
    if (ty < v0) v0 = ty;
    if (ty > v1) v1 = ty;
  }
  HOLD[0] = fdiv(u0, 2); HOLD[1] = fdiv(v0, 2);
  HOLD[2] = -fdiv(-u1, 2) - HOLD[0]; HOLD[3] = -fdiv(-v1, 2) - HOLD[1];
  for (let i = 0; i < 8; i += 2) { c[i] -= 2 * HOLD[0]; c[i + 1] -= 2 * HOLD[1]; }
  return true;
}

// A box as its `quat` turns it: its middle and its sizes (both doubled), and the three ways its
// sides run (65536 long; OU[3 * j + i] is how far side j goes along axis i).
const OC = new Float64Array(3), OH = new Float64Array(3), OU = new Float64Array(9);

/** Fills the above for an entity whose `poly` says `turned` and that has a `quat` that turns it (`q`: as that one turns it). False as for `turnedBox`;
 *  `spun`: for the turn of one that spins, whose pose is wanted even where it stands unturned (else a turn that ends there is not swept). */
function quatBox(w: World, id: number, loose?: boolean, q = w.comps.get('quat')?.get(id), spun = false): boolean {
  if (!q || !(spun || q.x || q.y || q.z) || !(loose || w.has(id, 'solid'))) return false;
  const p = w.get(id, 'pos')!, b = w.get(id, 'box')!, x = q.x as number, y = q.y as number, z = q.z as number, v = q.w as number;
  for (let i = 0; i < 3; i++) { OH[i] = side(b, i); OC[i] = 2 * at(p, i) + OH[i]; }
  // Whatever its length, a quaternion says one turn.
  const k = 131072 / (x * x + y * y + z * z + v * v);
  OU[0] = 65536 - Math.round((y * y + z * z) * k); OU[1] = Math.round((x * y + z * v) * k); OU[2] = Math.round((x * z - y * v) * k);
  OU[3] = Math.round((x * y - z * v) * k); OU[4] = 65536 - Math.round((x * x + z * z) * k); OU[5] = Math.round((y * z + x * v) * k);
  OU[6] = Math.round((x * z + y * v) * k); OU[7] = Math.round((y * z - x * v) * k); OU[8] = 65536 - Math.round((x * x + y * y) * k);
  return true;
}

/** The same for one that a `rot` turns, about its one axis: for what is asked of a box turned any way. `less`: as it stood so much of its angle back.
 *  `spun` as for `quatBox`: a spinning solid at angle 0, or one that stood at 0 `less` back, is still posed. */
function rotBox(w: World, id: number, loose?: boolean, less = 0, spun = false): boolean {
  const rot = w.get(id, 'rot');
  if (!rot || !(spun || rot.angle) || !(loose || w.has(id, 'solid'))) return false;
  const p = w.get(id, 'pos')!, b = w.get(id, 'box')!, k = rot.axis === 'x' ? 0 : rot.axis === 'y' ? 1 : 2, u = (k + 1) % 3, v = (k + 2) % 3;
  sinCos24((rot.angle as number) - less, SC);
  const sn = Math.round(SC[0] / 256), cs = Math.round(SC[1] / 256);
  for (let i = 0; i < 3; i++) { OH[i] = side(b, i); OC[i] = 2 * at(p, i) + OH[i]; }
  // (Not `fill`: that allocates once a number that is no small integer, a -0, has been put in the list.)
  for (let i = 0; i < 9; i++) OU[i] = 0;
  OU[4 * k] = 65536; OU[4 * u] = OU[4 * v] = cs; OU[3 * u + v] = sn; OU[3 * v + u] = -sn;
  return true;
}

// What `comes` found for a box that moves: how far (doubled) until it comes into the turned box
// and until it is out of it again; the way from the turned box to it where it comes in (three from FX);
// and, of the ways the two overlap as they stand, the one they are least far in on (three from GX),
// with whether the move does not take them further in on it, and how far in that is (doubled, squared).
// Kept in a typed array: a number that is no small integer, put in a variable up here, would be
// allocated anew every time.
const SW = new Float64Array(9), ENTER = 0, EXIT = 1, FX = 2, GX = 5, LEAST = 8;
let outward = false;

/**
 * A box (corner at pos[0..2], sizes at size[at..at + 2]) against the turned box `quatBox` filled
 * in. As it stands when `a` is -1: true when the two overlap. Going along axis `a` the way of
 * `sg`: true when it comes into the turned box, sooner or later, or is in it. Two boxes are
 * apart when their shadows on some line are: on one of the three axes, along one of the three
 * sides of the turned box, or across one of each.
 */
function comes(pos: number[], size: number[], at: number, a: number, sg: number): boolean {
  const px = 2 * pos[0] + size[at] - OC[0], py = 2 * pos[1] + size[at + 1] - OC[1], pz = 2 * pos[2] + size[at + 2] - OC[2];
  let least = Infinity, enter = -Infinity, exit = Infinity;
  for (let n = 0; n < 15; n++) {
    let lx = 0, ly = 0, lz = 0;
    if (n < 3) { lx = +(n === 0); ly = +(n === 1); lz = +(n === 2); }
    else if (n < 6) { lx = OU[3 * n - 9]; ly = OU[3 * n - 8]; lz = OU[3 * n - 7]; }
    else {
      const i = (n - 6) % 3, j = 3 * Math.floor((n - 6) / 3), ux = OU[j], uy = OU[j + 1], uz = OU[j + 2];
      if (i === 0) { ly = -uz; lz = uy; } else if (i === 1) { lx = uz; lz = -ux; } else { lx = -uy; ly = ux; }
    }
    const ll = lx * lx + ly * ly + lz * lz;
    // A side that runs along an axis: across the two there is no line.
    if (ll < 4096 && n > 5) continue;
    let r = size[at] * Math.abs(lx) + size[at + 1] * Math.abs(ly) + size[at + 2] * Math.abs(lz);
    for (let j = 0; j < 9; j += 3) r += (OH[j / 3] * Math.abs(OU[j] * lx + OU[j + 1] * ly + OU[j + 2] * lz)) / 65536;
    const p0 = px * lx + py * ly + pz * lz, deep = r - Math.abs(p0), v = a < 0 ? 0 : sg * (a === 0 ? lx : a === 1 ? ly : lz);
    if (!v) { if (deep <= 0) return false; }
    else {
      const t0 = (-r - p0) / v, t1 = (r - p0) / v;
      if (Math.min(t0, t1) > enter) { enter = Math.min(t0, t1); SW[FX] = v > 0 ? -lx : lx; SW[FX + 1] = v > 0 ? -ly : ly; SW[FX + 2] = v > 0 ? -lz : lz; }
      if (Math.max(t0, t1) < exit) exit = Math.max(t0, t1);
    }
    if (deep > 0 && (deep * deep) / ll < least) {
      least = (deep * deep) / ll;
      SW[GX] = p0 < 0 ? -lx : lx; SW[GX + 1] = p0 < 0 ? -ly : ly; SW[GX + 2] = p0 < 0 ? -lz : lz;
      outward = p0 * v >= 0;
    }
  }
  SW[ENTER] = enter; SW[EXIT] = exit; SW[LEAST] = least;
  return enter < exit;
}

/** Which other axis the way out of the last stop against a box turned by `quat` leans along most. */
let leans = 1;

/**
 * Where a mover's box, going `way` along `a` towards `to`, stops for the turned box `quatBox`
 * filled in: a unit before the two would touch. One it is already in (it has turned into the
 * mover) stops it only from going further in on the side it is least far in on, as a box does;
 * with `lift` it is put back up to where it came in.
 */
function stoppedQuat(to: number, way: number, cur: number[], size: number[], a: number, lift?: boolean): number {
  const from = cur[a], sg = way > 0 ? 1 : -1;
  if (!comes(cur, size, 0, a, sg) || SW[EXIT] <= 0 || (SW[ENTER] < 0 && outward)) return to;
  const n = SW[ENTER] < 0 && !lift ? GX : FX, b = (a + 1) % 3, c = (a + 2) % 3;
  leans = Math.abs(SW[n + b]) >= Math.abs(SW[n + c]) ? b : c;
  return cutShort(to, way, from, from + sg * (Math.floor(SW[ENTER] / 2) - 1), SW[n + a], SW[n + leans], rootUp(SW[n] * SW[n] + SW[n + 1] * SW[n + 1] + SW[n + 2] * SW[n + 2]), lift);
}

/**
 * The same for a mover that stands turned itself (`quatBox` or `rotBox` filled in for it; `cur`
 * and `size` are the box that holds it so) against the box `r`: asked the other way about, `r`
 * coming the other way at the mover's turned box.
 */
function stoppedTurned(to: number, way: number, cur: number[], size: number[], a: number, r: Block, lift?: boolean): number {
  const from = cur[a], sg = way > 0 ? 1 : -1;
  for (let i = 0; i < 3; i++) OC[i] = 2 * cur[i] + size[i];
  if (!comes(r, r, 3, a, -sg) || SW[EXIT] <= 0 || (SW[ENTER] < 0 && outward)) return to;
  const n = SW[ENTER] < 0 && !lift ? GX : FX, b = (a + 1) % 3, c = (a + 2) % 3;
  leans = Math.abs(SW[n + b]) >= Math.abs(SW[n + c]) ? b : c;
  return cutShort(to, way, from, from + sg * (Math.floor(SW[ENTER] / 2) - 1), -SW[n + a], -SW[n + leans], rootUp(SW[n] * SW[n] + SW[n + 1] * SW[n + 1] + SW[n + 2] * SW[n + 2]), lift);
}

// The 3D sweep of two solids (2026-12-04): a mover that stands turned any way against what is round,
// a polygon or turned, where the two do not lie across the same axis. The mover is a box turned any
// way, its middle at the origin (AM: where that is, doubled): doubled sizes AH and the ways its sides run AU (65536 long, as OU).
// What is in its way is another such box (`BO`: middle BC from the mover's, BH, BU) or a convex
// prism: the corners in BP (doubled, from the mover's middle) in the plane of axes bu and bv,
// standing from bk0 to bk1 along bk. Both are met by their shadows on lines, as `comes` meets two
// boxes: the sides of each, and across an edge of the one and an edge of the other.
const AH = new Float64Array(3), AU = new Float64Array(9), AM = [0, 0, 0], BC = new Float64Array(3), BH = new Float64Array(3), BU = new Float64Array(9);
let BO = false, bu = 0, bv = 1, bk = 2, bk0 = 0, bk1 = 0, bn = 0;
const BP: number[] = [], E3 = new Float64Array(3);
// The lines to look along, three numbers each, and how far apart the mover and the other are on one.
let LINES = new Float64Array(3 * 64);
let nl = 0, lo0 = 0, hi0 = 0;
// A circle is met as the polygon of RING sides around it: its corners as cos and sin of each (2^24), and of half a side's turn.
const RING = 32, RC: number[] = [], HALF: [number, number] = [0, 0];
for (let i = 0; i < RING; i++) { sinCos24(i * ((360 / RING) * 65536), SC); RC.push(SC[1], SC[0]); }
sinCos24((180 / RING) * 65536, HALF);

/** Adds the line (x, y, z) to look along, unless it has no length. */
function line(x: number, y: number, z: number): void {
  if (!x && !y && !z) return;
  if (LINES.length < 3 * nl + 3) { const more = new Float64Array(2 * LINES.length); more.set(LINES); LINES = more; }
  LINES[3 * nl] = x; LINES[3 * nl + 1] = y; LINES[3 * nl + 2] = z; nl++;
}

/** Adds the line across (x, y, z) and the edge (ex, ey, ez), unless the two run (all but) the same way. */
function across3(x: number, y: number, z: number, ex: number, ey: number, ez: number): void {
  const cx = y * ez - z * ey, cy = z * ex - x * ez, cz = x * ey - y * ex;
  // (Nearer than this to running the same way, rounding makes the line across them point anywhere.)
  if ((cx * cx + cy * cy + cz * cz) * 1048576 > (x * x + y * y + z * z) * (ex * ex + ey * ey + ez * ez)) line(cx, cy, cz);
}

/** The lines to look along for the mover and what `BO`, BU or BP say is in its way. */
function lines(): void {
  nl = 0;
  for (let j = 0; j < 9; j += 3) line(AU[j], AU[j + 1], AU[j + 2]);
  if (BO) {
    for (let j = 0; j < 9; j += 3) line(BU[j], BU[j + 1], BU[j + 2]);
    for (let i = 0; i < 9; i += 3) for (let j = 0; j < 9; j += 3) across3(AU[i], AU[i + 1], AU[i + 2], BU[j], BU[j + 1], BU[j + 2]);
    return;
  }
  const E = E3;
  E[0] = E[1] = E[2] = 0; E[bk] = 65536;
  line(E[0], E[1], E[2]);
  for (let i = 0; i < 9; i += 3) across3(AU[i], AU[i + 1], AU[i + 2], E[0], E[1], E[2]);
  for (let n = 0; n < bn; n += 2) {
    const m = (n + 2) % bn, du = BP[m] - BP[n], dv = BP[m + 1] - BP[n + 1];
    E[bk] = 0; E[bu] = dv; E[bv] = -du;
    line(E[0], E[1], E[2]);
    E[bu] = du; E[bv] = dv;
    for (let i = 0; i < 9; i += 3) across3(AU[i], AU[i + 1], AU[i + 2], E[0], E[1], E[2]);
  }
}

/** The shadow of what is in the mover's way on the line (x, y, z): from lo0 to hi0. */
function shadow(x: number, y: number, z: number): void {
  if (BO) {
    const p = BC[0] * x + BC[1] * y + BC[2] * z;
    let r = 0;
    for (let j = 0; j < 9; j += 3) r += (BH[j / 3] * Math.abs(BU[j] * x + BU[j + 1] * y + BU[j + 2] * z)) / 65536;
    lo0 = p - r; hi0 = p + r;
    return;
  }
  const lu = bu === 0 ? x : bu === 1 ? y : z, lv = bv === 0 ? x : bv === 1 ? y : z, lk = bk === 0 ? x : bk === 1 ? y : z;
  let l = Infinity, h = -Infinity;
  for (let n = 0; n < bn; n += 2) {
    const q = BP[n] * lu + BP[n + 1] * lv;
    if (q < l) l = q;
    if (q > h) h = q;
  }
  const k0 = bk0 * lk, k1 = bk1 * lk;
  lo0 = l + Math.min(k0, k1); hi0 = h + Math.max(k0, k1);
}

/**
 * The mover going along axis `a` the way of `sg` (`a` -1: as it stands) against what is in its
 * way: fills SW and `outward` as `comes` does, true when it comes into it, sooner or later, or is in it.
 */
function sweep3(a: number, sg: number): boolean {
  lines();
  let least = Infinity, enter = -Infinity, exit = Infinity;
  for (let n = 0; n < nl; n++) {
    const lx = LINES[3 * n], ly = LINES[3 * n + 1], lz = LINES[3 * n + 2], ll = lx * lx + ly * ly + lz * lz;
    let r = 0;
    for (let j = 0; j < 9; j += 3) r += (AH[j / 3] * Math.abs(AU[j] * lx + AU[j + 1] * ly + AU[j + 2] * lz)) / 65536;
    shadow(lx, ly, lz);
    // The mover's shadow is from -r to r; how far the two are in on this line, and from its middle to the other's.
    const deep = Math.min(r - lo0, hi0 + r), p0 = -(lo0 + hi0), v = a < 0 ? 0 : sg * (a === 0 ? lx : a === 1 ? ly : lz);
    if (!v) { if (deep <= 0) return false; }
    else {
      const t0 = (lo0 - r) / v, t1 = (hi0 + r) / v;
      if (Math.min(t0, t1) > enter) { enter = Math.min(t0, t1); SW[FX] = v > 0 ? -lx : lx; SW[FX + 1] = v > 0 ? -ly : ly; SW[FX + 2] = v > 0 ? -lz : lz; }
      if (Math.max(t0, t1) < exit) exit = Math.max(t0, t1);
    }
    if (deep > 0 && (deep * deep) / ll < least) {
      least = (deep * deep) / ll;
      SW[GX] = p0 < 0 ? -lx : lx; SW[GX + 1] = p0 < 0 ? -ly : ly; SW[GX + 2] = p0 < 0 ? -lz : lz;
      outward = p0 * v >= 0;
    }
  }
  SW[ENTER] = enter; SW[EXIT] = exit; SW[LEAST] = least;
  return enter < exit;
}

/** Where the mover stops for what `sweep3` is asked about, as `stoppedQuat` says it for a box. */
function stopped3(to: number, way: number, cur: number[], a: number, lift: boolean): number {
  const from = cur[a], sg = way > 0 ? 1 : -1;
  if (!sweep3(a, sg) || SW[EXIT] <= 0 || (SW[ENTER] < 0 && outward)) return to;
  const n = SW[ENTER] < 0 && !lift ? GX : FX, b = (a + 1) % 3, c = (a + 2) % 3;
  leans = Math.abs(SW[n + b]) >= Math.abs(SW[n + c]) ? b : c;
  return cutShort(to, way, from, from + sg * (Math.floor(SW[ENTER] / 2) - 1), SW[n + a], SW[n + leans], rootUp(SW[n] * SW[n] + SW[n + 1] * SW[n + 1] + SW[n + 2] * SW[n + 2]), lift);
}

// The shadow on x and y of the part of the turned mover that lies beside a circle along z: its
// corners and where its edges cross the circle's ends (SX, SY; SZ: how high each corner is), the order
// they go in along x (ORD), and the corners of the shadow (HULL).
const SX = new Float64Array(32), SY = new Float64Array(32), CX = new Float64Array(8), CY = new Float64Array(8), SZ = new Float64Array(8);
const ORD = new Int32Array(32), STACK = new Int32Array(64), HX = new Float64Array(32), HY = new Float64Array(32), HULL: number[] = [];

/**
 * Fills HULL with the shadow on x and y of the part of the mover (AH, AU, middle AM) between z0
 * and z1 (doubled): from the corner of the box that holds it (`cur`, doubled), going round as
 * `corners` does, each corner rounded away from the middle of the shadow so that it holds the whole
 * of it. Empty when no part of the mover is there. Moving across z, the mover meets a circle that
 * stands along z where this shadow meets it: as polygon against circle.
 */
function shade(cur: number[], z0: number, z1: number): void {
  let n = 0, lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 8; i++) {
    const s0 = i & 1 ? AH[0] : -AH[0], s1 = i & 2 ? AH[1] : -AH[1], s2 = i & 4 ? AH[2] : -AH[2];
    CX[i] = AM[0] - 2 * cur[0] + (s0 * AU[0] + s1 * AU[3] + s2 * AU[6]) / 65536;
    CY[i] = AM[1] - 2 * cur[1] + (s0 * AU[1] + s1 * AU[4] + s2 * AU[7]) / 65536;
    const z = (SZ[i] = AM[2] + (s0 * AU[2] + s1 * AU[5] + s2 * AU[8]) / 65536);
    if (z < lo) lo = z;
    if (z > hi) hi = z;
    if (z >= z0 && z <= z1) { SX[n] = CX[i]; SY[n] = CY[i]; n++; }
  }
  while (HULL.length) HULL.pop();
  if (hi <= z0 || lo >= z1) return;
  for (let i = 0; i < 8; i++) for (let bit = 1; bit < 8; bit <<= 1) {
    const j = i ^ bit;
    if (j < i) continue;
    for (let z = z0; ; z = z1) {
      if ((SZ[i] - z) * (SZ[j] - z) < 0) {
        const f = (z - SZ[i]) / (SZ[j] - SZ[i]);
        SX[n] = CX[i] + f * (CX[j] - CX[i]); SY[n] = CY[i] + f * (CY[j] - CY[i]); n++;
      }
      if (z === z1) break;
    }
  }
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += SX[i]; my += SY[i]; }
  mx /= n; my /= n;
  for (let i = 0; i < n; i++) {
    SX[i] = SX[i] > mx ? Math.ceil(SX[i]) : SX[i] < mx ? Math.floor(SX[i]) : Math.round(SX[i]);
    SY[i] = SY[i] > my ? Math.ceil(SY[i]) : SY[i] < my ? Math.floor(SY[i]) : Math.round(SY[i]);
    // In order along x, then y.
    let k = i;
    while (k > 0 && (SX[ORD[k - 1]] > SX[i] || (SX[ORD[k - 1]] === SX[i] && SY[ORD[k - 1]] > SY[i]))) { ORD[k] = ORD[k - 1]; k--; }
    ORD[k] = i;
  }
  // The lower side left to right, then the upper back (Andrew's chain): round the way that leaves the
  // inside on the left, as `corners` goes. A corner that does not turn left is taken out again.
  let h = 0;
  for (let m = 0, base = 2; m < 2 * n - 1; m++) {
    if (m === n) base = h + 1;
    const k = ORD[m < n ? m : 2 * n - 2 - m];
    while (h >= base && (SX[STACK[h - 1]] - SX[STACK[h - 2]]) * (SY[k] - SY[STACK[h - 2]]) - (SY[STACK[h - 1]] - SY[STACK[h - 2]]) * (SX[k] - SX[STACK[h - 2]]) <= 0) h--;
    STACK[h++] = k;
  }
  h--;
  if (h < 3) return;
  for (let i = 0; i < h; i++) { HX[i] = SX[STACK[i]]; HY[i] = SY[STACK[i]]; HULL.push(HX[i], HY[i]); }
}

/** Puts the corners `c` (doubled, from (2 cu, 2 cv) less the mover's middle mu, mv) in BP. */
function prism(c: number[], cu: number, cv: number): void {
  bn = c.length;
  for (let i = 0; i < bn; i += 2) { BP[i] = c[i] + cu; BP[i + 1] = c[i + 1] + cv; }
  while (BP.length > bn) BP.pop();
}

/**
 * Where the mover `id`, which stands turned, stops for `o` when the two do not lie across the
 * same axis (the mover turned by `quat`, or by `rot` about another axis than `o` is round, a
 * polygon or turned about) and `o` is round, a polygon or turned: met as solids in 3D. NaN when
 * that is not so, and `stop` goes on as before. A circle is met as the polygon of 32 sides
 * around it, so a mover stops up to half a percent of the radius short of it.
 */
function stop3(w: World, id: number, o: number, op: Comp | undefined, rr: boolean, to: number, way: number, cur: number[], size: number[], a: number, r: Block): number {
  let mk = -1;
  if (!quatBox(w, id, true)) {
    if (!rotBox(w, id, true)) return NaN;
    const ax = w.get(id, 'rot')!.axis;
    mk = ax === 'x' ? 0 : ax === 'y' ? 1 : 2;
  }
  for (let i = 0; i < 3; i++) { AH[i] = OH[i]; AM[i] = 2 * cur[i] + size[i]; }
  for (let i = 0; i < 9; i++) AU[i] = OU[i];
  let ps: number[][] | undefined, ring = false;
  BO = false;
  if (op && op.pts === 'turned') {
    if (quatBox(w, o)) {
      BO = true;
      OC[a] += back;
      for (let i = 0; i < 3; i++) { BC[i] = OC[i] - AM[i]; BH[i] = OH[i]; }
      for (let i = 0; i < 9; i++) BU[i] = OU[i];
    } else if (turnedBox(w, o)) {
      if (mk === 3 - pu - pv) return NaN;
      bu = pu; bv = pv; bk = 3 - pu - pv;
      prism(TURNED, 2 * r[bu] - AM[bu], 2 * r[bv] - AM[bv]);
    } else return NaN;
  } else if (op || rr) {
    if (mk === 2) return NaN;
    bu = 0; bv = 1; bk = 2;
    if (op) {
      const c = corners(op.pts as string);
      if (!c.length) return NaN;
      ps = pieces(c);
    } else ring = true;
  } else return NaN;
  bk0 = 2 * r[bk] - AM[bk]; bk1 = 2 * (r[bk] + r[bk + 3]) - AM[bk];
  if (ring && a !== 2) {
    // Across z: the shadow of the mover beside the circle, against the circle, exactly as a polygon
    // that moves meets one (in `stop`: the circle the mover, the other way).
    shade(cur, 2 * r[2], 2 * (r[2] + r[5]));
    if (!HULL.length) return to;
    CB[0] = r[0]; CB[1] = r[1]; CS[0] = r[3]; CS[1] = r[4]; MB[0] = cur[0]; MB[1] = cur[1];
    seam = undefined;
    const t = cur[a] - (stoppedPoly(r[a] - (to - cur[a]), -way, CB, CS, a, MB, true, HULL) - r[a]);
    if (t !== to) { bent = true; across = 1 - a; }
    return t;
  }
  const lift = a === 1 && way > 0 && lifts(w, id, o);
  let t = to;
  if (ps) for (let m = 0; m < ps.length; m++) { prism(ps[m], 2 * r[0] - AM[0], 2 * r[1] - AM[1]); t = stopped3(t, way, cur, a, lift); }
  else {
    if (ring) {
      // Its corners rounded away from its middle: the polygon holds the whole circle.
      const cx = 2 * r[0] + r[3] - AM[0], cy = 2 * r[1] + r[4] - AM[1], rad = Math.min(r[3], r[4]);
      bn = 2 * RING;
      for (let i = 0; i < bn; i += 2) {
        const dx = (rad * RC[i]) / HALF[1], dy = (rad * RC[i + 1]) / HALF[1];
        BP[i] = cx + (dx > 0 ? Math.ceil(dx) : Math.floor(dx)); BP[i + 1] = cy + (dy > 0 ? Math.ceil(dy) : Math.floor(dy));
      }
      while (BP.length > bn) BP.pop();
    }
    t = stopped3(t, way, cur, a, lift);
  }
  if (t !== to) { bent = N[1] !== 0; across = leans; }
  return t;
}

// Columns by field (src/store.ts), read without making a view: `asBox` is asked several million
// times in a search, and a world copied for each state makes its views afresh.
const R_ANGLE = schemaOf('rot').at.get('angle')!, B_W = schemaOf('box').at.get('w')!, B_H = schemaOf('box').at.get('h')!;

/**
 * Whether `id` surely stands as its own box, so `grow` need look no further. `grow` is asked of
 * every mover and every pair a trigger or an expect meets each tick wherever a scene has outlines,
 * and this is the usual answer (#206 made it 1.4 times slower to reach). Only a `rot` at an angle
 * or a `quat` turns anything (`fresh` with `turned`, `turnedBox`, `quatBox`), and a round one
 * without a `poly` stands turned only as a capsule, which a square box is not.
 */
function asBox(w: World, id: number): boolean {
  const c = w.comps;
  if (c.get('round')?.has(id) && !c.get('poly')?.has(id) && square(w, id)) return true;
  const rt = c.get('rot'), rr = rt ? rt.at(id) : -1;
  return (rr < 0 || !rt!.read(R_ANGLE)[rr]) && !c.get('quat')?.has(id);
}

/** Whether the box of `id` is square in x and y (or it has none): round on it is a circle, not a capsule. */
function square(w: World, id: number): boolean {
  const bt = w.comps.get('box'), br = bt ? bt.at(id) : -1;
  return br < 0 || bt!.read(B_W)[br] === bt!.read(B_H)[br];
}

/** Whether `id` is met as its box or the circle in it, as `meets` asks: no `poly`, not a capsule, not turned. */
function plain(w: World, id: number): boolean {
  return asBox(w, id) && !w.comps.get('poly')?.has(id) && (!w.comps.get('round')?.has(id) || square(w, id));
}

/**
 * In the index a turned solid has the box that holds it turned, so that what comes near it finds
 * it. True when `id` stands turned; `loose` as for `turnedBox`.
 */
function grow(w: World, id: number, r: Block, loose?: boolean): boolean {
  if (asBox(w, id)) return false;
  /*capsule*/if (fresh(w, id, true)) {
    if (cut2(w, id, PT, false, !!loose) < 0) return false;
    r[0] += KX; r[1] += KY; r[3] = KW; r[4] = KH;
    return true;
  }/*/capsule*/
  const pl = polyOf(w, id);
  if (!pl || pl.pts !== 'turned') return false;
  if (quatBox(w, id, loose)) {
    for (let i = 0; i < 3; i++) {
      const e = Math.ceil((OH[0] * Math.abs(OU[i]) + OH[1] * Math.abs(OU[3 + i]) + OH[2] * Math.abs(OU[6 + i])) / 65536) + 1;
      r[i] = fdiv(OC[i] - e, 2); r[i + 3] = -fdiv(-OC[i] - e, 2) - r[i];
    }
    return true;
  }
  if (!turnedBox(w, id, loose)) return false;
  r[pu] = HOLD[0]; r[pv] = HOLD[1]; r[pu + 3] = HOLD[2]; r[pv + 3] = HOLD[3];
  return true;
}

/** The corners of the `poly` of `id`, with `pu` and `pv` the axes they lie in; undefined when it goes as its box. */
function outline(w: World, id: number, pl: Comp | undefined): number[] | undefined {
  if (!pl) return undefined;
  if (pl.pts === 'turned') return turnedBox(w, id) ? TURNED : undefined;
  const c = corners(pl.pts as string);
  pu = 0; pv = 1;
  return c.length ? c : undefined;
}

/*capsule*/// Shapes met as parts (2026-12-16): a capsule (`round` on a box that is not square: a circle at
// each end of its longer side and the box between them) and a polygon written by its corners
// that its `rot` turns about z, the way Godot turns a CollisionPolygon2D and a CapsuleShape2D
// with their node. When one of the two that meet is such a shape, both are cut into parts:
// circles, boxes and convex polygons, each placed from the corner of the box the index holds
// the entity in (its own, or the one that holds it turned). A stop is the nearest any pair of
// parts makes, and an overlap is one of any pair, worked out exactly.
type Part = { k: number; x: number; y: number; w: number; h: number; c: number[]; s: boolean[] | undefined };
const PM: Part[] = [], PO: Part[] = [], PT: Part[] = [];
// The box that holds the parts last cut (from the entity's pos; KW, KH: its sizes).
let KX = 0, KY = 0, KW = 0, KH = 0;
const ZERO: number[] = [];

/** Whether `id` is met by parts: a capsule, or corners a `rot` about z turns (`turned`: only one that stands turned now). */
function fresh(w: World, id: number, turned?: boolean): boolean {
  const b = w.get(id, 'box'), r = w.get(id, 'rot'), ang = !!r && !!r.angle && r.axis === 'z' && !w.has(id, 'quat');
  if (!b) return false;
  if (w.has(id, 'round')) return b.w !== b.h && (!turned || ang);
  const pl = w.get(id, 'poly');
  return !!pl && pl.pts !== 'turned' && ang;
}

function slot(ps: Part[], i: number, k: number, x: number, y: number, ww: number, hh: number): Part {
  const p = (ps[i] ??= { k: 0, x: 0, y: 0, w: 0, h: 0, c: [], s: undefined });
  p.k = k; p.x = x; p.y = y; p.w = ww; p.h = hh; p.s = undefined;
  return p;
}

/** Turns (dx, dy), doubled, by the angle in SC: into TV. */
const TV = [0, 0];
function spin2(dx: number, dy: number): void {
  TV[0] = Math.round((dx * SC[1] - dy * SC[0]) / 16777216); TV[1] = Math.round((dx * SC[0] + dy * SC[1]) / 16777216);
}

/**
 * Cuts `id` into its parts in `ps` (`mover`: a solid that moves goes as its box or corners, as in `stop`); how many,
 * or -1 when it is turned some way they cannot say (by a `quat`, or about x or y). Places are doubled, from the
 * entity's pos, until the box that holds them is known (KX, KY, KW, KH); then from that box's corner.
 */
function cut2(w: World, id: number, ps: Part[], mover: boolean, loose: boolean): number {
  const b = w.get(id, 'box')!, bw = b.w as number, bh = b.h as number, rot = w.get(id, 'rot'), pl = polyOf(w, id);
  let ang = rot && rot.angle && !w.has(id, 'quat') ? (rot.angle as number) : 0;
  if (ang && rot!.axis !== 'z') {
    if (pl || w.has(id, 'round')) return -1;
    ang = 0;
  }
  if (ang) sinCos24(ang, SC);
  let n = 0;
  if (w.has(id, 'round') && !(mover && w.has(id, 'solid'))) {
    const lo = Math.min(bw, bh), L = Math.max(bw, bh) - lo, along = bw >= bh;
    // The two ends' middles, doubled: as far from the middle as the longer side is longer, along it as turned.
    let dx = along ? L : 0, dy = along ? 0 : L;
    if (ang) {
      spin2(dx, dy);
      // A circle's box has whole numbers for its corner: its middle (doubled) has the parity of its size.
      dx = 2 * Math.round((TV[0] - bw + lo) / 2) + bw - lo; dy = 2 * Math.round((TV[1] - bh + lo) / 2) + bh - lo;
    }
    for (let e = -1; e <= 1; e += 2) slot(ps, n++, 1, bw + e * dx - lo, bh + e * dy - lo, lo, lo);
    if (L) {
      const h = Math.ceil(lo / 2);
      if (!ang) {
        // Between the two middles (a half unit in from each where the short side is odd).
        if (bw > 2 * h && along) slot(ps, n++, 0, 2 * h, 0, bw - 2 * h, bh);
        else if (bh > 2 * h && !along) slot(ps, n++, 0, 0, 2 * h, bw, bh - 2 * h);
      } else {
        const p = slot(ps, n++, 2, 0, 0, 0, 0), c = p.c;
        c.length = 8;
        for (let i = 0; i < 4; i++) {
          const x = (i === 1 || i === 2 ? 1 : -1) * (along ? L : lo), y = (i > 1 ? 1 : -1) * (along ? lo : L);
          spin2(x, y);
          c[2 * i] = bw + TV[0]; c[2 * i + 1] = bh + TV[1];
        }
      }
    }
  } else if (pl && pl.pts === 'turned') {
    if (w.has(id, 'quat') && quatBox(w, id, true)) return -1;
    if (!turnedBox(w, id, loose)) slot(ps, n++, 0, 0, 0, bw, bh);
    else {
      // As the index holds it (`grow`): in the box HOLD.
      const p = w.get(id, 'pos')!, c = slot(ps, n++, 2, 0, 0, 0, 0).c;
      KX = HOLD[0] - (p.x as number); KY = HOLD[1] - (p.y as number); KW = HOLD[2]; KH = HOLD[3];
      c.length = 8;
      for (let i = 0; i < 8; i++) c[i] = TURNED[i];
      return n;
    }
  } else if (pl && corners(pl.pts as string).length) {
    const all = pieces(corners(pl.pts as string));
    for (let q = 0; q < all.length; q++) {
      const pc = all[q], p = slot(ps, n++, 2, 0, 0, 0, 0), c = p.c;
      p.s = cuts.get(pc);
      c.length = pc.length;
      for (let i = 0; i < pc.length; i += 2) {
        if (ang) { spin2(pc[i] - bw, pc[i + 1] - bh); c[i] = bw + TV[0]; c[i + 1] = bh + TV[1]; } else { c[i] = pc[i]; c[i + 1] = pc[i + 1]; }
      }
    }
  } else slot(ps, n++, w.has(id, 'round') && !(mover && w.has(id, 'solid')) ? 1 : 0, 0, 0, bw, bh);
  // The box that holds them all: turned, its own and as much more as they reach out of it; else its own.
  let x0 = 0, y0 = 0, x1 = 2 * bw, y1 = 2 * bh;
  for (let i = 0; i < n && ang; i++) {
    const p = ps[i];
    if (p.k === 2) for (let j = 0; j < p.c.length; j += 2) { x0 = Math.min(x0, p.c[j]); x1 = Math.max(x1, p.c[j]); y0 = Math.min(y0, p.c[j + 1]); y1 = Math.max(y1, p.c[j + 1]); }
    else { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x + 2 * p.w); y1 = Math.max(y1, p.y + 2 * p.h); }
  }
  KX = fdiv(x0, 2); KY = fdiv(y0, 2); KW = -fdiv(-x1, 2) - KX; KH = -fdiv(-y1, 2) - KY;
  for (let i = 0; i < n; i++) {
    const p = ps[i];
    if (p.k === 2) for (let j = 0; j < p.c.length; j += 2) { p.c[j] -= 2 * KX; p.c[j + 1] -= 2 * KY; }
    // A circle's or a box's corner, doubled until here, is a whole number of units.
    else { p.x = p.x / 2 - KX; p.y = p.y / 2 - KY; }
  }
  return n;
}

// A part placed: CP and ZP for a mover's, RP for what is in its way.
const CP = [0, 0, 0], ZP = [0, 0, 0];
const RP: Block = [0, 0, 0, 0, 0, 0, 0];

/** The stop of the mover's part `m` (CP, ZP placed) against the part `o` (RP placed), going `way` along `a` (x or y) towards `to`. */
function kern(to: number, way: number, a: number, m: Part, o: Part, lift: boolean): number {
  const b = 1 - a;
  seam = o.s; mseam = m.s;
  if (o.k === 2) return m.k === 2 ? stoppedShapes(to, way, CP, a, RP, m.c, o.c, lift) : stoppedPoly(to, way, CP, ZP, a, RP, m.k === 1, o.c, lift);
  if (m.k === 2) {
    if (o.k === 0) {
      BOX[2] = BOX[4] = 2 * RP[3]; BOX[5] = BOX[7] = 2 * RP[4]; seam = undefined;
      return stoppedShapes(to, way, CP, a, RP, m.c, BOX, lift);
    }
    // The circle as the mover, the other way: how far it could go is how far this one can.
    CB[0] = RP[0]; CB[1] = RP[1]; CS[0] = RP[3]; CS[1] = RP[4]; MB[0] = CP[0]; MB[1] = CP[1]; seam = m.s;
    return CP[a] - (stoppedPoly(RP[a] - (to - CP[a]), -way, CB, CS, a, MB, true, m.c) - RP[a]);
  }
  if (m.k || o.k) return stoppedRound(to, way, CP, ZP, a, RP, m.k === 1, o.k === 1);
  // Two boxes: only where they lie beside each other across the move.
  if (!(CP[b] < RP[b] + RP[b + 3] && CP[b] + ZP[b] > RP[b])) return to;
  const t = stopped(to, way, CP, ZP, a, RP);
  if (t !== to) { N[0] = -way; N[1] = 0; N[2] = 1; }
  return t;
}

/** `stop` where the mover or what is in its way is met by parts; NaN where they cannot say (a turn they do not take, a move along z). */
function partStop(w: World, id: number, o: number, to: number, way: number, cur: number[], size: number[], a: number, r: Block): number {
  const nm = cut2(w, id, PM, true, true);
  let no = 1;
  if (o >= 0) no = cut2(w, o, PO, false, false);
  else slot(PO, 0, 0, 0, 0, r[3], r[4]);
  if (nm < 0 || no < 0) return NaN;
  // Along z they are met as boxes, where their outlines overlap.
  if (a > 1) return partsMeet(nm, 2 * cur[0], 2 * cur[1], no, 2 * r[0], 2 * r[1]) ? stopped(to, way, cur, size, a, r) : to;
  const lift = o >= 0 && a === 1 && way > 0 && lifts(w, id, o);
  let t = to;
  RP[2] = r[2]; RP[5] = r[5]; RP[6] = o; CP[2] = cur[2]; ZP[2] = size[2];
  for (let i = 0; i < nm; i++) {
    const m = PM[i], off = a ? m.y : m.x;
    CP[0] = cur[0] + m.x; CP[1] = cur[1] + m.y; ZP[0] = m.w; ZP[1] = m.h;
    for (let j = 0; j < no; j++) {
      const p = PO[j];
      RP[0] = r[0] + p.x; RP[1] = r[1] + p.y; RP[3] = p.w; RP[4] = p.h;
      t = kern(t + off, way, a, m, p, lift) - off;
    }
  }
  seam = mseam = undefined;
  if (t !== to) { bent = true; across = 1 - a; }
  return t;
}

/** Does the point (x, y) lie less than `R` from the convex polygon `c` placed at (ox, oy)? All doubled. */
function nearPoly(c: number[], ox: number, oy: number, x: number, y: number, R: number): boolean {
  let inside = true, best = Infinity;
  for (let i = 0; i < c.length; i += 2) {
    const j = (i + 2) % c.length, ax = ox + c[i], ay = oy + c[i + 1], ex = c[j] - c[i], ey = c[j + 1] - c[i + 1];
    if ((x - ax) * ey - (y - ay) * ex >= 0) inside = false;
    const ll = ex * ex + ey * ey, t = ll ? Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / ll)) : 0;
    const qx = x - ax - t * ex, qy = y - ay - t * ey;
    best = Math.min(best, qx * qx + qy * qy);
  }
  return inside || best < R * R;
}

/** Is a corner of `q` (at qx, qy) inside every side of `c` (at cx, cy)? False when one side of `c` has all of `q` outside. */
function sides(c: number[], cx: number, cy: number, q: number[], qx: number, qy: number): boolean {
  for (let i = 0; i < c.length; i += 2) {
    const j = (i + 2) % c.length, nx = c[j + 1] - c[i + 1], ny = c[i] - c[j];
    let out = true;
    for (let k = 0; k < q.length && out; k += 2) out = (qx + q[k] - cx - c[i]) * nx + (qy + q[k + 1] - cy - c[i + 1]) * ny >= 0;
    if (out) return false;
  }
  return true;
}

const BQ = [0, 0, 0, 0, 0, 0, 0, 0];
/** The corners of a box part (doubled, from its corner), for the overlap of two outlines. */
function boxCorners(p: Part, into: number[]): number[] {
  into[0] = into[1] = into[3] = into[6] = 0; into[2] = into[4] = 2 * p.w; into[5] = into[7] = 2 * p.h;
  return into;
}

/** Do the parts in PM (from (ax, ay)) and PO (from (bx, by)) overlap anywhere? All doubled. */
function partsMeet(na: number, ax: number, ay: number, nb: number, bx: number, by: number): boolean {
  for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) {
    let p = PM[i], q = PO[j], px = ax, py = ay, qx = bx, qy = by;
    if (q.k === 1 && p.k !== 1) { const t = p; p = q; q = t; px = bx; py = by; qx = ax; qy = ay; }
    if (p.k === 1) {
      const R = p.w, cx = px + 2 * p.x + R, cy = py + 2 * p.y + R;
      if (q.k === 1) {
        const S = q.w, dx = qx + 2 * q.x + S - cx, dy = qy + 2 * q.y + S - cy;
        if (dx * dx + dy * dy < (R + S) * (R + S)) return true;
      } else if (q.k === 2 ? nearPoly(q.c, qx, qy, cx, cy, R) : nearPoly(boxCorners(q, BQ), qx + 2 * q.x, qy + 2 * q.y, cx, cy, R)) return true;
      continue;
    }
    const pc = p.k === 2 ? p.c : boxCorners(p, BOX), qc = q.k === 2 ? q.c : boxCorners(q, BQ);
    const pox = px + (p.k === 2 ? 0 : 2 * p.x), poy = py + (p.k === 2 ? 0 : 2 * p.y), qox = qx + (q.k === 2 ? 0 : 2 * q.x), qoy = qy + (q.k === 2 ? 0 : 2 * q.y);
    if (sides(pc, pox, poy, qc, qox, qoy) && sides(qc, qox, qoy, pc, pox, poy)) return true;
  }
  return false;
}
/*/capsule*/

/**
 * Does the polygon `c` overlap the box from (x0, y0) to (x1, y1)? All doubled, the box from
 * where the polygon stands. Not when one of its sides has the whole box outside it.
 */
function within(c: number[], x0: number, y0: number, x1: number, y1: number): boolean {
  for (let i = 0; i < c.length; i += 2) {
    const j = (i + 2) % c.length, nx = c[j + 1] - c[i + 1], ny = c[i] - c[j];
    // The corner of the box that is furthest in.
    if (((nx > 0 ? x0 : x1) - c[i]) * nx + ((ny > 0 ? y0 : y1) - c[i + 1]) * ny >= 0) return false;
  }
  return true;
}

/** The same for an outline that may bend inwards: does one of its pieces? */
function touches(c: number[], x0: number, y0: number, x1: number, y1: number): boolean {
  const ps = pieces(c);
  for (let i = 0; i < ps.length; i++) if (within(ps[i], x0, y0, x1, y1)) return true;
  return false;
}

// The boxes of the two that `meets` is asked about: their own, or the ones that hold them turned.
const HA: Block = [0, 0, 0, 0, 0, 0, 0], HB: Block = [0, 0, 0, 0, 0, 0, 0];

/** Fills `r` with the box of `id`: its own, or the one that holds it as it stands turned (true then). */
function hold(w: World, id: number, r: Block): boolean {
  boxIn(w, id, r);
  return grow(w, id, r, true);
}

/** Fills `r` with the box of `id`, its own. */
function boxIn(w: World, id: number, r: Block): void {
  const p = w.get(id, 'pos')!, b = w.get(id, 'box')!;
  for (let i = 0; i < 3; i++) { r[i] = at(p, i); r[i + 3] = side(b, i); }
}

/** Does `id`, which stands turned, overlap the box `r`? (Along the axis `rot` turns it about, `meets` has seen that it does.) */
function turnedMeets(w: World, id: number, r: Block): boolean {
  if (quatBox(w, id, true)) return comes(r, r, 3, -1, 0);
  turnedBox(w, id, true);
  const x0 = 2 * (r[pu] - HOLD[0]), y0 = 2 * (r[pv] - HOLD[1]);
  return within(TURNED, x0, y0, x0 + 2 * r[pu + 3], y0 + 2 * r[pv + 3]);
}

/** Does the polygon whose corners `pts` names, standing at `at`, overlap the box `o`? One that names none is its box. */
function inside(pts: string, at: Block, o: Block): boolean {
  const c = corners(pts), x0 = 2 * (o[0] - at[0]), y0 = 2 * (o[1] - at[1]);
  return !c.length || touches(c, x0, y0, x0 + 2 * o[3], y0 + 2 * o[4]);
}

/**
 * Do two entities with pos and box overlap? As boxes, unless one is `round` or a `poly`.
 * A circle is met by its centre and reach; a polygon meets the other's box. One with
 * `poly turned` is met as its `rot` or `quat` turns it, solid or not (a trigger that turns),
 * against the other's box, or the box that holds the other if that stands turned too.
 */
function meets(w: World, a: number, b: number, near?: boolean): boolean {
  // `near` false: the caller saw that their own boxes are apart. Only one that stands turned reaches out of its box.
  // Two that are plain (the usual pair an expect or a trigger asks about) skip the questions about turns and parts.
  const simple = plain(w, a) && plain(w, b);
  if (near === false) {
    if (simple) return false;
    if (polyOf(w, a)?.pts !== 'turned' && polyOf(w, b)?.pts !== 'turned'/*capsule*/ && !fresh(w, a, true) && !fresh(w, b, true)/*/capsule*/) return false;
  }
  const ta = !simple && hold(w, a, HA), tb = !simple && hold(w, b, HB);
  if (simple) { boxIn(w, a, HA); boxIn(w, b, HB); }
  for (let i = 0; i < 3; i++) if (!(HA[i] < HB[i] + HB[i + 3] && HA[i] + HA[i + 3] > HB[i])) return false;
  /*capsule*/if (!simple && (fresh(w, a) || fresh(w, b))) {
    const n1 = cut2(w, a, PM, false, true), x1 = 2 * (at(w.get(a, 'pos')!, 0) + KX), y1 = 2 * (at(w.get(a, 'pos')!, 1) + KY);
    const n2 = cut2(w, b, PO, false, true), x2 = 2 * (at(w.get(b, 'pos')!, 0) + KX), y2 = 2 * (at(w.get(b, 'pos')!, 1) + KY);
    if (n1 >= 0 && n2 >= 0) return partsMeet(n1, x1, y1, n2, x2, y2);
  }/*/capsule*/
  if ((ta && !turnedMeets(w, a, HB)) || (tb && !turnedMeets(w, b, HA))) return false;
  const apoly = simple ? undefined : polyOf(w, a), bpoly = simple ? undefined : polyOf(w, b);
  if ((apoly && !ta && !inside(apoly.pts as string, HA, HB)) || (bpoly && !tb && !inside(bpoly.pts as string, HB, HA))) return false;
  const ar = w.has(a, 'round'), br = w.has(b, 'round');
  if (!ar && !br) return true;
  let sum = 0;
  for (let i = 0; i < 2; i++) {
    const ac = 2 * HA[i] + HA[i + 3], bc = 2 * HB[i] + HB[i + 3];
    // From the centre of a circle to the other: its centre, or the nearest point of its box.
    const e = ar && br ? ac - bc : ar ? Math.max(0, 2 * HB[i] - ac, ac - bc - HB[i + 3]) : Math.max(0, 2 * HA[i] - bc, bc - ac - HA[i + 3]);
    sum += e * e;
  }
  const reach = (ar ? Math.min(HA[3], HA[4]) : 0) + (br ? Math.min(HB[3], HB[4]) : 0);
  return sum < reach * reach;
}

/**
 * The stop at `stop` if that is before `to`, never behind where the mover is unless what it
 * stands on has come up under it (`lift`); what it met is kept for `turn` and `slide`.
 */
function cutShort(to: number, way: number, from: number, stop: number, na: number, nb: number, len: number, lift?: boolean): number {
  const res = way > 0 ? Math.min(to, lift ? stop : Math.max(stop, from)) : Math.max(to, Math.min(stop, from));
  if (res !== to) { N[0] = na; N[1] = nb; N[2] = len; }
  return res;
}

/**
 * Where a mover has to stop when it (`mr`) or what is in its way (`rr`) is round, for a
 * move along x or y. The circle meets a flat side as a box would; past the end of a side it
 * meets the corner, or the other circle, later by the half chord at that height, or not
 * at all. The root is rounded up: a stop is never inside the other shape.
 */
function stoppedRound(to: number, way: number, cur: number[], size: number[], a: number, r: Block, mr: boolean, rr: boolean): number {
  const b = 1 - a, from = cur[a];
  const mc = 2 * cur[b] + size[b], rc = 2 * r[b] + r[b + 3], rca = 2 * r[a] + r[a + 3];
  const reach = (mr ? Math.min(size[0], size[1]) : 0) + (rr ? Math.min(r[3], r[4]) : 0);
  // How far apart they are across the move (and on which side), and where along it the other's outline is centred.
  const side = mr && rr ? mc - rc : mr ? (mc < 2 * r[b] ? mc - 2 * r[b] : Math.max(0, mc - rc - r[b + 3])) : rc < 2 * cur[b] ? 2 * cur[b] - rc : Math.min(0, mc + size[b] - rc);
  const e = Math.abs(side);
  if (e >= reach) return to;
  const at = rr ? rca : way > 0 ? 2 * r[a] : 2 * (r[a] + r[a + 3]);
  // Already past it and moving away.
  if (way > 0 ? 2 * from + size[a] >= at : 2 * from + size[a] <= at) return to;
  const half = e ? rootUp(reach * reach - e * e) : reach;
  // The mover's centre stops there if it is the circle; its leading side does if it is a box.
  const lead = mr ? size[a] : way > 0 ? 2 * size[a] : 0;
  const stop = way > 0 ? Math.floor((at - half - lead) / 2) : Math.ceil((at + half - lead) / 2);
  return cutShort(to, way, from, stop, way > 0 ? -half : half, side, reach);
}

/**
 * The same against a polygon with corners `c`. A box stops at the nearest the polygon comes
 * within the box's own span across the move. A circle stops where it first touches a side
 * (the side moved out by the radius) or a corner (the half chord, as above). What cannot be
 * had exactly is rounded towards the mover: a stop is never inside the polygon.
 */
// For the pieces of a polygon that bends inwards: which sides of the piece that stands in the
// way, and of the piece that moves, are cuts. Nothing is met on a cut, so no way out is taken from one.
let seam: boolean[] | undefined, mseam: boolean[] | undefined;

function stoppedPoly(to: number, way: number, cur: number[], size: number[], a: number, r: Block, mr: boolean, c: number[], lift?: boolean): number {
  const b = 1 - a, from = cur[a], oa = 2 * r[a], ob = 2 * r[b], n = c.length;
  // In (along, across) the corners go round the other way when along is y.
  const s = a ? -1 : 1;
  if (!mr) {
    const s0 = 2 * cur[b], s1 = s0 + 2 * size[b];
    let near = Infinity, far = -Infinity, lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n, pa = oa + c[i + a], pb = ob + c[i + b], qa = oa + c[j + a], qb = ob + c[j + b];
      if (pb < lo) lo = pb;
      if (pb > hi) hi = pb;
      if (pb >= s0 && pb <= s1) { if (pa < near) near = pa; if (pa > far) far = pa; }
      // Where this side crosses the two edges of the box's span.
      for (let q = s0; ; q = s1) {
        if ((pb < q && qb > q) || (pb > q && qb < q)) {
          const x = ((qa - pa) * (q - pb)) / (qb - pb);
          if (pa + Math.floor(x) < near) near = pa + Math.floor(x);
          if (pa + Math.ceil(x) > far) far = pa + Math.ceil(x);
        }
        if (q === s1) break;
      }
    }
    // Beside the span, or behind the mover's middle: not in the way.
    const mid = 2 * (2 * from + size[a]);
    if (near > far || !(lo < s1 && hi > s0) || (way > 0 ? near + far <= mid : near + far >= mid)) return to;
    // What the box met there. A side that comes into its span, where that side is nearest, is met
    // by a corner of the box, and the way out is the side's; a corner inside the span meets the
    // box's flat face.
    const lead = way > 0 ? near : far;
    let na = -way, nb = 0, nl = 1;
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n, pa = oa + c[i + a], pb = ob + c[i + b], qa = oa + c[j + a], qb = ob + c[j + b];
      if (pb > s0 && pb < s1 && pa === lead) { na = -way; nb = 0; nl = 1; break; }
      if (pb === qb || pa === qa || (seam && seam[i >> 1]) || !(Math.max(pb, qb) > s0 && Math.min(pb, qb) < s1)) continue;
      for (let q = s0; ; q = s1) {
        if (Math.min(pb, qb) <= q && q <= Math.max(pb, qb)) {
          const x = ((qa - pa) * (q - pb)) / (qb - pb);
          if (pa + (way > 0 ? Math.floor(x) : Math.ceil(x)) === lead) { na = s * (qb - pb); nb = -s * (qa - pa); nl = rootUp((qa - pa) * (qa - pa) + (qb - pb) * (qb - pb)); }
        }
        if (q === s1) break;
      }
    }
    return cutShort(to, way, from, way > 0 ? fdiv(near - 2 * size[a], 2) : -fdiv(-far, 2), na, nb, nl, lift);
  }
  const R = Math.min(size[0], size[1]), ca = 2 * from + size[a], cb = 2 * cur[b] + size[b];
  let best = way > 0 ? Infinity : -Infinity, na = 0, nb = 0, nl = 1;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n, pa = oa + c[i + a], pb = ob + c[i + b], ea = oa + c[j + a] - pa, eb = ob + c[j + b] - pb;
    const e = cb - pb;
    if (Math.abs(e) < R && (way > 0 ? ca < pa : ca > pa)) {
      const half = rootUp(R * R - e * e), h = way > 0 ? pa - half : pa + half;
      if (way > 0 ? h < best : h > best) { best = h; na = h - pa; nb = e; nl = R; }
    }
    // A side that faces the mover: the centre can come no nearer than the radius to its line.
    if (eb && s * eb * way < 0 && !(seam && seam[i >> 1])) {
      const len = rootUp(ea * ea + eb * eb), x = (s * R * len + e * ea) / eb;
      const h = pa + (way > 0 ? Math.floor(x) : Math.ceil(x)), line = pa + (e * ea) / eb;
      // Only where the touch is on the side itself, and the centre has not crossed the line.
      const t = (h - pa) * ea + e * eb;
      if (t >= 0 && t <= ea * ea + eb * eb && (way > 0 ? ca < line && h < best : ca > line && h > best)) { best = h; na = s * eb; nb = -s * ea; nl = len; }
    }
  }
  if (best === Infinity || best === -Infinity) return to;
  return cutShort(to, way, from, way > 0 ? fdiv(best - size[a], 2) : -fdiv(size[a] - best, 2), na, nb, nl, lift);
}

/** The side `edge` was last found on, or -1 for a corner. */
let found = -1;

/**
 * The furthest (`top`) or the nearest place along `a` that the polygon `c`, standing at
 * (oa, ob), has at `q` across; rounded outwards. A corner at an end of the span looked at
 * counts as on the one side that goes on into the span (`inward`: 1 when the span is above
 * `q`, -1 when below, 0 when `q` is inside it).
 */
function edge(c: number[], oa: number, ob: number, a: number, q: number, top: boolean, inward: number): number {
  const b = 1 - a, n = c.length;
  let best = top ? -Infinity : Infinity;
  found = -1;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n, pa = oa + c[i + a], pb = ob + c[i + b], qa = oa + c[j + a], qb = ob + c[j + b];
    let x: number, on = -1;
    if (pb === q) {
      x = pa;
      if (inward) {
        const h = (i + n - 2) % n, out = Math.sign(qb - q) === inward, back = Math.sign(ob + c[h + b] - q) === inward;
        if (out !== back) on = out ? i : h;
      }
    } else if (qb !== q && (pb < q) !== (qb < q)) {
      const t = ((qa - pa) * (q - pb)) / (qb - pb);
      x = pa + (top ? Math.ceil(t) : Math.floor(t));
      on = i;
    } else continue;
    if (top ? x > best : x < best) { best = x; found = on; }
  }
  return best;
}

/**
 * A mover that is a polygon (`mc`, from where it is) against a polygon (`oc`, from `r`): how far
 * it can go is the least gap between the leading side of the one and the facing side of the
 * other, and that is at a corner of one of the two. Rounded towards the mover, as above.
 */
function stoppedShapes(to: number, way: number, cur: number[], a: number, r: Block, mc: number[], oc: number[], lift?: boolean): number {
  const b = 1 - a, from = cur[a], ma = 2 * from, mb = 2 * cur[b], oa = 2 * r[a], ob = 2 * r[b], up = way > 0, s = a ? -1 : 1;
  let mlo = Infinity, mhi = -Infinity, olo = Infinity, ohi = -Infinity, m0 = Infinity, m1 = -Infinity;
  for (let i = 0; i < mc.length; i += 2) {
    const q = mb + mc[i + b];
    if (q < mlo) mlo = q;
    if (q > mhi) mhi = q;
  }
  for (let i = 0; i < oc.length; i += 2) {
    const q = ob + oc[i + b];
    if (q < olo) olo = q;
    if (q > ohi) ohi = q;
  }
  // Where the two lie beside each other across the move; nowhere, and it is not in the way.
  const lo = Math.max(mlo, olo), hi = Math.min(mhi, ohi);
  if (lo >= hi) return to;
  let gap = Infinity, o0 = Infinity, o1 = -Infinity, na = -way, nb = 0, nl = 1;
  for (let pass = 0; pass < 2; pass++) {
    const c = pass ? oc : mc, base = pass ? ob : mb;
    for (let i = 0; i < c.length; i += 2) {
      const q = base + c[i + b];
      if (q < lo || q > hi) continue;
      const inward = q === lo ? 1 : q === hi ? -1 : 0;
      const lead = edge(mc, ma, mb, a, q, up, inward), le = mseam && mseam[found >> 1] ? -1 : found;
      const rear = edge(mc, ma, mb, a, q, !up, inward), back = edge(oc, oa, ob, a, q, up, inward);
      const face = edge(oc, oa, ob, a, q, !up, inward), fe = seam && seam[found >> 1] ? -1 : found;
      o0 = Math.min(o0, back, face); o1 = Math.max(o1, back, face);
      m0 = Math.min(m0, lead, rear); m1 = Math.max(m1, lead, rear);
      const g = up ? face - lead : lead - face;
      if (g >= gap) continue;
      gap = g; na = -way; nb = 0; nl = 1;
      // A corner on a slanted side: the way out is that side's. Two flat faces, or two corners: straight back.
      for (let k = 0; k < 2; k++) {
        const e = k ? le : fe, of = k ? mc : oc;
        if (e < 0) continue;
        const j = (e + 2) % of.length, ea = of[j + a] - of[e + a], eb = of[j + b] - of[e + b];
        if (ea && eb) { na = s * eb; nb = -s * ea; nl = rootUp(ea * ea + eb * eb); break; }
      }
    }
  }
  // One it is in already, and behind its middle: not in the way. The middles are of what the two
  // have where they lie beside each other: a corner of the mover that has yet to pass is in the
  // way, though the middle of the whole of it has gone by.
  if (gap < 0 && (up ? o0 + o1 <= m0 + m1 : o0 + o1 >= m0 + m1)) return to;
  return cutShort(to, way, from, up ? from + fdiv(gap, 2) : from - fdiv(gap, 2), na, nb, nl, lift);
}

// Lists that are filled again for every stop: a move in two of three axes, what is in the way
// where it will be at the end of the tick, a box as a polygon, and the two of a move turned about.
const C2 = [0, 0], Z2 = [0, 0], CB = [0, 0], CS = [0, 0];
const R2: Block = [0, 0, 0, 0, 0, 0, 0], MB: Block = [0, 0, 0, 0, 0, 0, 0];
const BOX = [0, 0, 0, 0, 0, 0, 0, 0], BOXES = [BOX];

/** Whether `o` turns as the ticks go by. */
function spins(w: World, o: number): boolean {
  const q = w.get(o, 'quat');
  return !!(w.get(o, 'rot')?.spin || (q && (q.sx || q.sy || q.sz)));
}

/** Whether the solid `o`, moving or turning, carries the body `id`: what has come up under it then lifts it. */
function lifts(w: World, id: number, o: number): boolean {
  const ov = w.get(o, 'vel');
  if (!(ov && (ov.x || ov.y || ov.z)) && !spins(w, o)) return false;
  const ride = w.get(id, 'body')?.ride;
  return !!ride && w.ids.get(ride as string) === o;
}

/**
 * Where the mover `id`, going `way` along `a` towards `to`, stops for `r`: by the outlines the
 * two have. The mover's is its circle or its named corners, in x and y; a solid that is shoved
 * goes by its corners or its box. Along the axis an outline does not lie in, it is met as a box,
 * and only where the two overlap as outlines.
 */
function stop(id: number, to: number, way: number, cur: number[], size: number[], a: number, r: Block): number {
  const w = now.w, o = r[6], rounds = w.comps.get('round');
  if (o === skip) return to;
  /*capsule*/if (fresh(w, id) || (o >= 0 && fresh(w, o))) {
    const t = partStop(w, id, o, to, way, cur, size, a, r);
    if (t === t) return t;
  }/*/capsule*/
  const op = o >= 0 ? polyOf(w, o) : undefined;
  // A mover that stands turned against what is round, a polygon or turned, the two not across the same axis: in 3D.
  if (o >= 0 && polyOf(w, id)?.pts === 'turned' && (op || rounds?.has(o)) && !rounds?.has(id)) {
    const t = stop3(w, id, o, op, !op && !!rounds?.has(o), to, way, cur, size, a, r);
    if (t === t) return t;
  }
  // A box turned any way is met by the mover's box, whatever outline that has.
  if (op && op.pts === 'turned' && quatBox(w, o)) {
    OC[a] += back;
    const t = stoppedQuat(to, way, cur, size, a, a === 1 && way > 0 && lifts(w, id, o));
    if (t !== to) { bent = N[1] !== 0; across = leans; }
    return t;
  }
  const oc = outline(w, o, op), rr = !oc && o >= 0 && !!rounds && rounds.has(o);
  const mp = polyOf(w, id), mt = !!mp && mp.pts === 'turned';
  // A mover that stands turned itself (a crate that is shoved too) meets a plain box or a tile as it stands.
  if (!oc && mt && !rr && (quatBox(w, id, true) || rotBox(w, id, true))) {
    // One that spins has turned a corner down into what it stands on: it is put back up on it.
    const t = stoppedTurned(to, way, cur, size, a, r, a === 1 && way > 0 && spins(w, id));
    if (t !== to) { bent = N[1] !== 0; across = leans; }
    return t;
  }
  const u = oc ? pu : 0, v = oc ? pv : 1, flat = u === 0 && v === 1;
  const mr = flat && !!rounds && rounds.has(id) && !w.has(id, 'solid');
  // Something round, a polygon or a solid turned by `rot` it meets by its own four corners where a
  // `rot` turns it too and the two outlines lie across the same axis. Otherwise (one of the two
  // turned by `quat`, or about another axis) as the box that holds it turned: `cur` and `size`.
  let mc: number[] | undefined;
  if (mt) { if (!mr && !quatBox(w, id, true) && turnedBox(w, id, true, MT) && pu === u && pv === v) mc = MT; }
  else if (flat && !mr && mp && corners(mp.pts as string).length) mc = corners(mp.pts as string);
  let t: number;
  if (!oc && !mc && !mr && !rr) t = stopped(to, way, cur, size, a, r);
  else {
    // A solid that moves has moved already (sim.ts): what lands on it lands where it now is,
    // and what it carries stays where it stood on it. A polygon that has come up under the
    // body it carries, moving or turning, lifts it.
    const rb = r, lift = !!oc && a === 1 && way > 0 && lifts(w, id, o);
    if (a !== u && a !== v) {
      if (oc && !touches(oc, 2 * (cur[u] - rb[u]), 2 * (cur[v] - rb[v]), 2 * (cur[u] + size[u] - rb[u]), 2 * (cur[v] + size[v] - rb[v]))) return to;
      if (mc && !touches(mc, 2 * (rb[u] - cur[u]), 2 * (rb[v] - cur[v]), 2 * (rb[u] + rb[u + 3] - cur[u]), 2 * (rb[v] + rb[v + 3] - cur[v]))) return to;
      t = stopped(to, way, cur, size, a, rb);
    } else {
      const ai = a === u ? 0 : 1;
      let c2 = cur, s2 = size, r2 = rb;
      if (!flat) {
        C2[0] = cur[u]; C2[1] = cur[v]; Z2[0] = size[u]; Z2[1] = size[v];
        R2[0] = rb[u]; R2[1] = rb[v]; R2[3] = rb[u + 3]; R2[4] = rb[v + 3]; R2[6] = o;
        c2 = C2; s2 = Z2; r2 = R2;
      }
      // An outline that bends inwards is met piece by piece: the stop is the nearest that any of them makes.
      const ops = oc ? pieces(oc) : BOXES, mps = mc ? pieces(mc) : BOXES;
      t = to;
      if (mc && rr) {
        // The circle as the mover, the other way: how far it could go is how far this one can.
        CB[0] = r2[0]; CB[1] = r2[1]; CS[0] = r2[3]; CS[1] = r2[4]; MB[0] = c2[0]; MB[1] = c2[1];
        for (let m = 0; m < mps.length; m++) {
          seam = cuts.get(mps[m]);
          t = cur[a] - (stoppedPoly(r2[ai] - (t - cur[a]), -way, CB, CS, ai, MB, true, mps[m]) - r2[ai]);
        }
      } else if (mc) {
        if (!oc) { BOX[2] = BOX[4] = 2 * r2[3]; BOX[5] = BOX[7] = 2 * r2[4]; }
        for (let m = 0; m < mps.length; m++) for (let n = 0; n < ops.length; n++) {
          mseam = cuts.get(mps[m]); seam = cuts.get(ops[n]);
          t = stoppedShapes(t, way, c2, ai, r2, mps[m], ops[n], lift);
        }
      } else if (oc) for (let n = 0; n < ops.length; n++) {
        seam = cuts.get(ops[n]);
        t = stoppedPoly(t, way, c2, s2, ai, r2, mr, ops[n], lift);
      } else t = stoppedRound(to, way, c2, s2, ai, r2, mr, rr);
      if (t !== to) { bent = true; across = a === u ? v : u; }
      return t;
    }
  }
  if (t !== to) bent = false;
  return t;
}

/**
 * After a stop along `a`. A round mover with `bounce` (`bn`) that met an outline: what speed it
 * had towards the thing is taken away, and `keep` of that is given back the other way unless it
 * was slower than `rest`. What it had along the thing stays, so it slides off a corner and
 * down a slope. True when the speed was dealt with here.
 */
function turn(id: number, v: Comp, a: number, bn: Comp | undefined, rest: number, cur: number[], size: number[], to: number): boolean {
  live = bent;
  if (bent) { KEPT[0] = N[0]; KEPT[1] = N[1]; KEPT[2] = N[2]; keptAcross = across; }
  if (!bn || !bent || !now.w.has(id, 'round')) return false;
  const b = across, pa = P[a], pb = P[b], va = v[pa] as number, vb = v[pb] as number, len = N[2];
  const into = (va * N[0] + vb * N[1]) / len;
  if (into >= 0) return true;
  const k = (-into > rest ? 1 + (bn.keep as number) / 65536 : 1) * into / len;
  v[pa] = Math.round(va - k * N[0]) | 0;
  v[pb] = Math.round(vb - k * N[1]) | 0;
  // Wedged is asked of a slow one by how strong gravity is, not by how much of it is along `a`: in a V the
  // stop that sends it back can be across gravity (along x), where `rest` is 0 (2026-12-05).
  const w = now.w, still = Math.max(rest, (2 * Math.max(Math.abs(w.gx), Math.abs(w.gy), Math.abs(w.gz))) / w.hz);
  if (-into <= still && wedged(id, v[pa] as number, v[pb] as number, a, b, cur, size, to, still)) { v[pa] = 0; v[pb] = 0; }
  return true;
}

const WP = [0, 0, 0], WN = [0, 0, 0];

/**
 * Whether a round mover, slow (both ways no faster than `rest`) and just turned along what stopped it (the way out N, along `a`
 * and `b`), is wedged: a tick of its new speed (`ta`, `tb`) along either axis runs into
 * something else whose way out it goes against. Then it has nowhere to roll and keeps none of
 * that speed. Without this a ball in a V took gravity along one side into the other, and back,
 * every tick for ever (2026-12-03). Nothing found leaves N, `bent` and `across` as they were.
 */
function wedged(id: number, ta: number, tb: number, a: number, b: number, cur: number[], size: number[], to: number, rest: number): boolean {
  if ((!ta && !tb) || ta * ta + tb * tb > rest * rest) return false;
  const hz = now.w.hz, n0 = N[0], n1 = N[1], n2 = N[2], bt = bent, ac = across;
  let hit = false;
  for (let i = 0; i < 2 && !hit; i++) {
    const x = i ? b : a, t = i ? tb : ta;
    if (!t) continue;
    WP[0] = cur[0]; WP[1] = cur[1]; WP[2] = cur[2]; WP[a] = to;
    const go = Math.sign(t) * Math.max(1, Math.ceil(Math.abs(t) / hz)), want = (WP[x] + go) | 0;
    const y = i ? a : b;
    bent = false;
    if (reach(id, WP, size, x, want, go) === want) continue;
    // The way out of what the probe met, on a and b: an outline's, if it lies across them, or a box's flat face.
    if (!bent) { WN[x] = -go; WN[y] = 0; }
    else if (across === y) { WN[x] = N[0]; WN[y] = N[1]; }
    else continue;
    // Not the same line as the first, and the new speed goes into it.
    if (n0 * WN[b] - n1 * WN[a] !== 0 && ta * WN[a] + tb * WN[b] < 0) hit = true;
  }
  N[0] = n0; N[1] = n1; N[2] = n2; bent = bt; across = ac;
  return hit;
}

/**
 * After that stop, for a mover the keys walk (`ctrl`) where gravity does not pull it along
 * the thing: what was left of the move goes on along the slanted side or round the corner it
 * met, first across (away from the thing), then along. Where it ends on `a`; `cur` is moved.
 */
function slide(id: number, cur: number[], size: number[], a: number, to: number, free: number): number {
  if (!live) return to;
  live = false;
  const w = now.w, b = keptAcross;
  // Gravity along `a` or `b` (spelt out: a list or a function made here would be allocated every time).
  const pulled = (a !== 0 && b !== 0 ? 0 : w.gx) || (a !== 1 && b !== 1 ? 0 : w.gy) || (a !== 2 && b !== 2 ? 0 : w.gz);
  if (!KEPT[0] || !KEPT[1] || !w.has(id, 'ctrl') || (w.has(id, 'body') && pulled)) return to;
  const left = free - to, k = (left * KEPT[0]) / (KEPT[2] * KEPT[2]);
  const sb = Math.trunc(-k * KEPT[1]) | 0, sa = Math.trunc(left - k * KEPT[0]) | 0;
  cur[a] = to;
  if (sb) cur[b] = reach(id, cur, size, b, (cur[b] + sb) | 0, sb);
  return sa ? reach(id, cur, size, a, (to + sa) | 0, sa) : to;
}

/**
 * For the 3D view, which is not the simulation (floats are fine here): OBJ text of the outline
 * as a prism through the depth of the box, with two corners of the box named so that it is
 * fitted to the box as it lies in it. A circle is a prism of 32 sides.
 */
function mesh(w: World, id: number, asked: Set<string>, to: { addMesh(name: string, obj: string): void }): string | undefined {
  const b = w.get(id, 'box'), pl = w.get(id, 'poly'), disc = w.has(id, 'round');
  const c = !disc && pl ? corners(pl.pts as string) : [];
  if (!b || (!disc && !c.length)) return undefined;
  const bw = b.w as number, bh = b.h as number, name = `${disc ? 'round' : pl!.pts} ${bw} ${bh}`;
  if (asked.has(name)) return name;
  asked.add(name);
  const rim: number[] = [];
  // A capsule's rim: each half of the circle moved out to its end of the longer side.
  const k = Math.min(bw, bh), out1 = (v: number): number => Math.sign(Math.round(v * 1e6));
  if (disc) for (let i = 0; i < 32; i++) { const cs = Math.cos((i * Math.PI) / 16), sn = Math.sin((i * Math.PI) / 16); rim.push(bw + k * cs/*capsule*/ + out1(cs) * (bw - k)/*/capsule*/, bh + k * sn/*capsule*/ + out1(sn) * (bh - k)/*/capsule*/); }
  // A polygon that bends inwards is a prism for each of its pieces, with no wall where it was cut.
  const out: string[] = [], faces: string[] = [];
  let base = 0;
  for (const at of disc ? [rim] : pieces(c)) {
    const n = at.length / 2, inner = cuts.get(at);
    // OBJ has y up: the corners are written with y from the bottom of the box.
    for (let z = 0; z < 2; z++) for (let i = 0; i < n; i++) out.push(`v ${at[2 * i]} ${2 * bh - at[2 * i + 1]} ${z}`);
    const ring = [...Array(n).keys()];
    faces.push(`f ${ring.map((i) => base + i + 1).join(' ')}`, `f ${ring.map((i) => base + 2 * n - i).join(' ')}`);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; if (!inner?.[i]) faces.push(`f ${base + j + 1} ${base + i + 1} ${base + i + 1 + n} ${base + j + 1 + n}`); }
    base += 2 * n;
  }
  out.push(`v 0 0 0`, `v ${2 * bw} ${2 * bh} 1`, ...faces);
  to.addMesh(name, out.join('\n'));
  return name;
}

// The box of a solid that moved this tick, for `pushed`, and how far back along the axis asked
// about (doubled) a box turned by `quat` is to be taken: that one is not placed by the box handed over.
const PB: Block = [0, 0, 0, 0, 0, 0, 0];
let back = 0;

/**
 * What a moving solid that is not a plain box came into this tick goes ahead of it (where
 * there is no room for that, the solid is stopped): the mover `id` (at `cur`, moved here), for each of the `n` solids in `ids`
 * but the one it stands on (`ride`: that one carries it). How far it is in is asked the other
 * way about: the solid put back where it was, and the mover gone as far towards it as the
 * solid has come. Where that would have stopped it is where the solid has pushed it from.
 */
function pushed(id: number, cur: number[], size: number[], ids: number[], n: number, ride: string | undefined, k: number): void {
  const w = now.w;
  for (let m = 0; m < n; m++) {
    const s = ids[m], v = w.get(s, 'vel');
    if (w.names[s] === ride) continue;
    hold(w, s, PB);
    PB[6] = s;
    if (v) for (let a = 0; a < 3; a++) {
      const by = v[P[a]] ? tickShare(v[P[a]] as number, k, w.hz) : 0, far = Math.abs(by);
      if (!by || !(cur[0] < PB[0] + PB[3] + far && PB[0] - far < cur[0] + size[0] && cur[1] < PB[1] + PB[4] + far && PB[1] - far < cur[1] + size[1] && cur[2] < PB[2] + PB[5] + far && PB[2] - far < cur[2] + size[2])) continue;
      PB[a] -= by; back = -2 * by;
      const deep = stop(id, cur[a] - by, -by, cur, size, a, PB) + by - cur[a];
      PB[a] += by; back = 0;
      if (deep * by <= 0) continue;
      // As step does for a box: where the mover is caught against something solid, the solid is
      // stopped by it. It goes back to where the two touch (its box here too) and loses its speed
      // that way, or turns round if it paces along it; the index is told where it now is.
      const want = cur[a] + deep, short = (cur[a] = reach(id, cur, size, a, want, deep)) - want;
      if (!short) continue;
      const sp = w.get(s, 'pos')!;
      sp[P[a]] = (sp[P[a]] as number) + short;
      PB[a] += short;
      v[P[a]] = w.get(s, 'pace')?.axis === P[a] ? -(v[P[a]] as number) : 0;
      reindex(w);
    }
    // One that spins where it stands sweeps aside what it has turned into: out the way the two are
    // least far in, a unit clear, as far as there is room. (What stands on it is carried instead.)
    // A turn that took its far end more than half its thickness would step over a thing, or put it
    // out on the wrong side: that turn is gone through in parts, the oldest first, and until the
    // last of them (the solid as it stands) the solid is not in the way of what it sweeps.
    if (!spins(w, s) || polyOf(w, s)?.pts !== 'turned') continue;
    for (let i = (parts = swept(w, s, cur, size)) - 1; i >= 0; i--) {
      skip = i ? s : -2;
      if (!(i ? posed(w, s, i) : w.has(s, 'quat') ? quatBox(w, s, false, undefined, true) : rotBox(w, s, false, 0, true)) || !comes(cur, size, 0, -1, 0)) continue;
      const gx = SW[GX], gy = SW[GX + 1], gz = SW[GX + 2], far = (Math.ceil(Math.sqrt(SW[LEAST])) + 2) / (2 * Math.sqrt(gx * gx + gy * gy + gz * gz));
      for (let a = 0; a < 3; a++) {
        const g = SW[GX + a], by = g > 0 ? Math.ceil(far * g) : -Math.ceil(-far * g);
        if (by) cur[a] = reach(id, cur, size, a, cur[a] + by, by);
      }
    }
  }
}

// The solid whose last turn is being gone through (-2: none), in how many parts, and a quaternion to turn back.
let skip = -2, parts = 1;
const QK: Comp = { x: 0, y: 0, z: 0, w: 0 };

/**
 * In how many parts the turn the solid `s` made at the end of the last tick is gone through for
 * the mover at `cur`: one (the solid as it stands now) unless that turn took its far end more than
 * half its least thickness (across the axis, for one a `rot` turns), and the mover is within its
 * reach. 32 at most.
 */
function swept(w: World, s: number, cur: number[], size: number[]): number {
  const angle = lastTurn(w, s), p = w.get(s, 'pos')!, b = w.get(s, 'box')!, q = w.has(s, 'quat');
  let least = Infinity, all = 0, apart = 0;
  for (let i = 0; i < 3; i++) {
    // From the solid's middle to the mover's box, doubled: further than the solid is from corner to corner, it is out of reach.
    const e = side(b, i), g = Math.abs(2 * cur[i] + size[i] - 2 * at(p, i) - e) - size[i];
    all += e * e;
    if (g > 0) apart += g * g;
    if ((q || !SPUN[i]) && e < least) least = e;
  }
  // (3754936: a radian in degrees, in fixed-point. No turn, or a box with no thickness: one part.)
  return apart > all ? 1 : Math.min(32, Math.ceil((angle * Math.sqrt(all)) / (least * 3754936)) || 1);
}

/** `quatBox` or `rotBox` for the solid `s` as it stood `i` of those parts of its last turn back. */
function posed(w: World, s: number, i: number): boolean {
  const q = w.get(s, 'quat'), f = -i / parts;
  if (!q) return rotBox(w, s, false, -Math.round((SPUN[0] + SPUN[1] + SPUN[2]) * f), true);
  QK.x = q.x; QK.y = q.y; QK.z = q.z; QK.w = q.w;
  // (`| 0`: an axis it does not turn about would give -0, which is made anew each time it is handed over.)
  spinQuat(QK, Math.round(SPUN[0] * f) | 0, Math.round(SPUN[1] * f) | 0, Math.round(SPUN[2] * f) | 0);
  return quatBox(w, s, false, QK, true);
}

const TURNS = ask('solid', 'pos', 'box');

/** Adds the solids that stand turned and spin to the `n` in `ids` that moved (those not there already): how many there then are. */
function spun(w: World, ids: number[], n: number): number {
  const all = find(w, TURNS), had = n;
  next: for (let i = 0; i < all.length; i++) {
    const s = all[i];
    if (polyOf(w, s)?.pts !== 'turned' || !spins(w, s)) continue;
    for (let m = 0; m < had; m++) if (ids[m] === s) continue next;
    ids[n++] = s;
  }
  return n;
}

const SPUN = [0, 0, 0], MID = [0, 0, 0];

/** The turn `o` made at the end of the last tick: about each axis into SPUN, and how many degrees in all (none before the first tick). */
function lastTurn(w: World, o: number): number {
  const q = w.get(o, 'quat'), rot = w.get(o, 'rot'), hz = w.hz, k = (w.tick + hz - 1) % hz;
  SPUN[0] = SPUN[1] = SPUN[2] = 0;
  if (!w.tick) return 0;
  if (q) { SPUN[0] = tickShare(q.sx as number, k, hz); SPUN[1] = tickShare(q.sy as number, k, hz); SPUN[2] = tickShare(q.sz as number, k, hz); }
  else if (rot && rot.spin) SPUN[rot.axis === 'x' ? 0 : rot.axis === 'y' ? 1 : 2] = tickShare(rot.spin as number, k, hz);
  return isqrt(SPUN[0] * SPUN[0] + SPUN[1] * SPUN[1] + SPUN[2] * SPUN[2]);
}

/**
 * A body that stands on a solid with `poly turned` that spins goes round with it: its feet, by
 * the turn the solid made at the end of the last tick, about the middle of the solid's box.
 * Sideways that is added to its own move (`d`); up or down it is taken there first.
 */
function carry(o: number, id: number, cur: number[], size: number[], d: number[]): void {
  const w = now.w, hz = w.hz;
  if (polyOf(w, o)?.pts !== 'turned') return;
  const angle = lastTurn(w, o);
  if (!angle) return;
  sinCos24(angle, SC);
  const p = w.get(o, 'pos')!, b = w.get(o, 'box')!, sn = SC[0] / 16777216, cs = SC[1] / 16777216;
  const ux = SPUN[0] / angle, uy = SPUN[1] / angle, uz = SPUN[2] / angle;
  // The middle of the solid, doubled, where it was before this tick's move of its own: the body
  // has yet to go along with that. (What the backend moves has not gone yet either.)
  const ov = w.physics && w.has(o, 'rigid') ? undefined : w.get(o, 'vel');
  for (let a = 0; a < 3; a++) MID[a] = 2 * (p[P[a]] as number) + (b[S[a]] as number) - (ov ? 2 * tickShare(ov[P[a]] as number, w.tick % hz, hz) : 0);
  // From there to the middle of the body's feet, doubled.
  const rx = 2 * cur[0] + size[0] - MID[0], ry = 2 * cur[1] + (w.gy < 0 ? 0 : 2 * size[1]) - MID[1], rz = 2 * cur[2] + size[2] - MID[2];
  const along = (ux * rx + uy * ry + uz * rz) * (1 - cs);
  const dy = Math.round((ry * cs + (uz * rx - ux * rz) * sn + uy * along - ry) / 2);
  d[0] += Math.round((rx * cs + (uy * rz - uz * ry) * sn + ux * along - rx) / 2);
  d[2] += Math.round((rz * cs + (ux * ry - uy * rx) * sn + uz * along - rz) / 2);
  if (dy) cur[1] = reach(id, cur, size, 1, cur[1] + dy, dy);
}

round.meets = meets;
round.stop = stop;
round.turn = turn;
round.slide = slide;
round.grow = grow;
round.still = (w: World, a: number, b = a): boolean => asBox(w, a) && (a === b || asBox(w, b));
round.mesh = mesh;
round.pushed = pushed;
round.spun = spun;
round.carry = carry;
round.parts = (pts: string): number[][] => pieces(corners(pts));
