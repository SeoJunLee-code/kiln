// Outlines that are not boxes. `round`: the circle inside the entity's box. `poly`: the
// polygon its corners name, or (`poly turned`) the box as its `rot` or its `quat` turns it.
// For blocking and for overlap. A circle and named corners lie in x and y; a box turned by
// `rot` lies across the axis it is turned about, one turned by `quat` any way at all.
// A polygon that bends inwards is cut into triangles, and is where any of them is.
//
// A part of its own: loaded when a game has something round or a poly, others do not carry it.
// Whole numbers only. Lengths are doubled so that a centre is a whole number too, and a
// root is rounded up, so the same sums give the same stop on every machine.
import { fdiv, isqrt, parseFx, sinCos24 } from './fx.ts';
import { now, overlap, reach, round, stopped } from './sim.ts';
import type { Block } from './sim.ts';
import type { Comp, World } from './world.ts';

const P = ['x', 'y', 'z'], S = ['w', 'h', 'd'];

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
  if (cut.size > 4096) { cut.clear(); split.clear(); }
  cut.set(pts, c);
  return c;
}

/**
 * A polygon that bends inwards, as triangles that fill it: their corners (`p`, each as
 * `corners` gives them), which of the polygon's corners those are (`ix`), and for each the
 * sides that are cuts through the polygon, not sides of it (`in`: bit k for the side from its
 * corner k).
 */
interface Parts { p: number[][]; ix: number[]; in: number[] }
const split = new Map<number[], Parts | null>();

/** Twice the area of the corners i, j, k of `c`: above 0 when they go round as `corners` has them. */
const bend = (c: number[], i: number, j: number, k: number): number =>
  (c[2 * j] - c[2 * i]) * (c[2 * k + 1] - c[2 * j + 1]) - (c[2 * j + 1] - c[2 * i + 1]) * (c[2 * k] - c[2 * j]);

/**
 * The triangles of the polygon `c` when a corner of it bends inwards; null for a convex one
 * (it is met whole), and for one that crosses itself (it is met as if it were convex). An ear is
 * cut off at a time: a corner that bends outwards with no other corner in or on its triangle.
 * The first such corner is taken, so the same text is always cut the same way.
 */
function parts(c: number[]): Parts | null {
  let s = split.get(c);
  if (s !== undefined) return s;
  s = null;
  const n = c.length >> 1, left: number[] = [];
  let dent = false;
  for (let i = 0; i < n; i++) { left.push(i); if (bend(c, i, (i + 1) % n, (i + 2) % n) < 0) dent = true; }
  if (dent) {
    const made: Parts = { p: [], ix: [], in: [] };
    while (left.length > 2) {
      const m = left.length;
      let k = 0;
      for (; k < m; k++) {
        const i = left[(k + m - 1) % m], j = left[k], l = left[(k + 1) % m];
        if (bend(c, i, j, l) <= 0) continue;
        let free = true;
        for (let q = 0; q < m && free; q++) {
          const o = left[q];
          if (o !== i && o !== j && o !== l && bend(c, i, j, o) >= 0 && bend(c, j, l, o) >= 0 && bend(c, l, i, o) >= 0) free = false;
        }
        if (!free) continue;
        made.p.push([c[2 * i], c[2 * i + 1], c[2 * j], c[2 * j + 1], c[2 * l], c[2 * l + 1]]);
        made.ix.push(i, j, l);
        made.in.push(+(j !== (i + 1) % n) | (+(l !== (j + 1) % n) << 1) | (+(i !== (l + 1) % n) << 2));
        left.splice(k, 1);
        break;
      }
      if (k === m) break;
    }
    if (left.length === 2) s = made;
  }
  split.set(c, s);
  return s;
}

// The box of a solid as its `rot` turns it: the two axes it lies in, its corners (doubled, from
// the corner of the box that holds them), and that box.
let pu = 0, pv = 1;
const TURNED = [0, 0, 0, 0, 0, 0, 0, 0], HOLD = [0, 0, 0, 0];
const SC: [number, number] = [0, 0];

/**
 * Fills the above for a solid whose `poly` says `turned`. False when it stands as its box: no
 * `rot`, or one at 0, or not a solid. A crate that is pushed stays its box as well. With a
 * `quat` it is that which turns it (`turned3`), as it is for the view and for rigid bodies.
 */
function turnedBox(w: World, id: number): boolean {
  const rot = w.get(id, 'rot');
  if (!rot || !rot.angle || !w.has(id, 'solid') || w.has(id, 'push') || w.has(id, 'quat')) return false;
  const p = w.get(id, 'pos')!, b = w.get(id, 'box')!, k = rot.axis === 'x' ? 0 : rot.axis === 'y' ? 1 : 2;
  pu = (k + 1) % 3; pv = (k + 2) % 3;
  sinCos24(rot.angle as number, SC);
  const su = b[S[pu]] as number, sv = b[S[pv]] as number, cu = 2 * (p[P[pu]] as number) + su, cv = 2 * (p[P[pv]] as number) + sv;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < 4; i++) {
    // From the middle, going round as `corners` does.
    const x = i === 1 || i === 2 ? su : -su, y = i > 1 ? sv : -sv;
    const tx = cu + Math.round((x * SC[1] - y * SC[0]) / 16777216), ty = cv + Math.round((x * SC[0] + y * SC[1]) / 16777216);
    TURNED[2 * i] = tx; TURNED[2 * i + 1] = ty;
    if (tx < u0) u0 = tx;
    if (tx > u1) u1 = tx;
    if (ty < v0) v0 = ty;
    if (ty > v1) v1 = ty;
  }
  HOLD[0] = fdiv(u0, 2); HOLD[1] = fdiv(v0, 2);
  HOLD[2] = -fdiv(-u1, 2) - HOLD[0]; HOLD[3] = -fdiv(-v1, 2) - HOLD[1];
  for (let i = 0; i < 8; i += 2) { TURNED[i] -= 2 * HOLD[0]; TURNED[i + 1] -= 2 * HOLD[1]; }
  return true;
}

// The box of a solid as its `quat` turns it: its eight corners (x, y, z of each, doubled; corner
// k is at the far end on x when k has bit 0, on y bit 1, on z bit 2), the box that holds them,
// and where its own three axes point (M[3 * row + axis], unit length).
const Q8: number[] = new Array(24).fill(0), HOLD3 = [0, 0, 0, 0, 0, 0], M = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** Fills `m` with the turn of `q`: plain divisions and products, so every machine has the same nine numbers. */
function turnOf(q: Comp, m: number[]): boolean {
  const x = q.x as number, y = q.y as number, z = q.z as number, v = q.w as number, n = x * x + y * y + z * z + v * v;
  if (!n || !(x || y || z)) return false;
  m[0] = (v * v + x * x - y * y - z * z) / n; m[1] = (2 * (x * y - v * z)) / n; m[2] = (2 * (x * z + v * y)) / n;
  m[3] = (2 * (x * y + v * z)) / n; m[4] = (v * v - x * x + y * y - z * z) / n; m[5] = (2 * (y * z - v * x)) / n;
  m[6] = (2 * (x * z - v * y)) / n; m[7] = (2 * (y * z + v * x)) / n; m[8] = (v * v - x * x - y * y + z * z) / n;
  return true;
}

/**
 * Fills the above for a solid whose `poly` says `turned` and that has a `quat`. False when it
 * stands as its box: a `quat` that turns nothing, or not a solid, or a crate that is pushed.
 */
function turned3(w: World, id: number): boolean {
  const q = w.get(id, 'quat');
  if (!q || !w.has(id, 'solid') || w.has(id, 'push') || !turnOf(q, M)) return false;
  const p = w.get(id, 'pos')!, b = w.get(id, 'box')!;
  for (let a = 0; a < 3; a++) {
    const c = 2 * (p[P[a]] as number) + (b[S[a]] as number);
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < 8; k++) {
      const at = c + Math.round((k & 1 ? 1 : -1) * (b.w as number) * M[3 * a] + (k & 2 ? 1 : -1) * (b.h as number) * M[3 * a + 1] + (k & 4 ? 1 : -1) * (b.d as number) * M[3 * a + 2]);
      Q8[3 * k + a] = at;
      if (at < lo) lo = at;
      if (at > hi) hi = at;
    }
    HOLD3[a] = fdiv(lo, 2); HOLD3[a + 3] = -fdiv(-hi, 2) - HOLD3[a];
  }
  return true;
}

/** In the index a turned solid has the box that holds it turned, so that what comes near it finds it. */
function grow(w: World, id: number, r: Block): void {
  const pl = w.comps.get('poly')?.get(id);
  if (!pl || pl.pts !== 'turned') return;
  if (turned3(w, id)) for (let a = 0; a < 6; a++) r[a] = HOLD3[a];
  else if (turnedBox(w, id)) { r[pu] = HOLD[0]; r[pv] = HOLD[1]; r[pu + 3] = HOLD[2]; r[pv + 3] = HOLD[3]; }
}

// The sides of that box, each by its four corners going round: the low and the high side on x, on y, on z.
const SIDES = [0, 2, 6, 4, 1, 3, 7, 5, 0, 1, 5, 4, 2, 3, 7, 6, 0, 1, 3, 2, 4, 5, 7, 6];
// A side as it is cut down to what lies in a mover's way: for each corner where it is along the
// move and on the two axes across it, and which of those two it was cut on (bit 0, bit 1).
let V1: number[] = [], V2: number[] = [];

/** Cuts the `n` corners in V1 down to those with `sign` * (place on `k`) <= `sign` * `at`. How many are left, in V1. */
function clip(n: number, k: number, at: number, sign: number): number {
  let m = 0;
  for (let i = 0; i < n; i++) {
    const p = 4 * i, q = 4 * ((i + 1) % n), dp = sign * (V1[p + k] - at), dq = sign * (V1[q + k] - at);
    // A corner that lies on the cut is on it as much as one the cut made.
    if (dp <= 0) { V2[m] = V1[p]; V2[m + 1] = V1[p + 1]; V2[m + 2] = V1[p + 2]; V2[m + 3] = dp ? V1[p + 3] : V1[p + 3] | k; m += 4; }
    if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) {
      const t = dp / (dp - dq);
      for (let j = 0; j < 3; j++) V2[m + j] = j === k ? at : V1[p + j] + t * (V1[q + j] - V1[p + j]);
      // On a cut both ends lie on, it lies on that one too.
      V2[m + 3] = (V1[p + 3] & V1[q + 3]) | k;
      m += 4;
    }
  }
  const t = V1; V1 = V2; V2 = t;
  return m >> 2;
}

/** The axis across the move that the last stop at a box turned by `quat` leans on. */
let lean = 0;

/**
 * Where a mover's box, going `way` along `a` towards `to`, stops for the box in Q8. As at a
 * polygon: it stops at the nearest the turned box comes within the mover's own span on the two
 * axes across the move, and that is found on the six sides, each cut down to that span.
 * The way out is that of a side that faces the mover and that the mover has come up against
 * with what it has furthest that way: a corner, or an edge or a face where the side does not
 * lean on an axis. That is where the nearest point of the side lies on the edge of the span
 * on every axis the side leans on. Else it is straight back (a corner or an edge of the box).
 */
function stoppedTurned(to: number, way: number, cur: number[], size: number[], a: number, lift: boolean): number {
  const b = (a + 1) % 3, c = (a + 2) % 3, from = cur[a];
  const b0 = 2 * cur[b], b1 = b0 + 2 * size[b], c0 = 2 * cur[c], c1 = c0 + 2 * size[c];
  let near = Infinity, far = -Infinity, lob = Infinity, hib = -Infinity, loc = Infinity, hic = -Infinity, met = -1, at = Infinity;
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const k = 3 * SIDES[4 * f + i];
      V1[4 * i] = Q8[k + a]; V1[4 * i + 1] = Q8[k + b]; V1[4 * i + 2] = Q8[k + c]; V1[4 * i + 3] = 0;
    }
    let n = clip(4, 1, b0, -1);
    if (n) n = clip(n, 1, b1, 1);
    if (n) n = clip(n, 2, c0, -1);
    if (n) n = clip(n, 2, c1, 1);
    // The side looks out along its own axis of the box, one way or the other: does it face the mover, and on which axes does it lean?
    const k = f >> 1, s = f & 1 ? 1 : -1, faces = s * M[3 * a + k] * way < -1e-6;
    const leans = (Math.abs(M[3 * b + k]) > 1e-6 ? 1 : 0) | (Math.abs(M[3 * c + k]) > 1e-6 ? 2 : 0);
    for (let i = 0; i < n; i++) {
      const x = V1[4 * i], y = V1[4 * i + 1], z = V1[4 * i + 2];
      if (x < near) near = x;
      if (x > far) far = x;
      if (y < lob) lob = y;
      if (y > hib) hib = y;
      if (z < loc) loc = z;
      if (z > hic) hic = z;
      if (faces && (V1[4 * i + 3] & leans) === leans && (way > 0 ? x : -x) < at) { at = way > 0 ? x : -x; met = f; }
    }
  }
  // Beside the span (or only touching it), or behind the mover's middle: not in the way.
  if (!(lob < hib && loc < hic) || (way > 0 ? near + far <= 2 * (2 * from + size[a]) : near + far >= 2 * (2 * from + size[a]))) return to;
  let na = -way, nb = 0, nl = 1;
  // The side counts when it is where the mover stops: within the one step a stop is rounded by.
  if (met >= 0 && at <= (way > 0 ? near : -far) + 1) {
    const k = met >> 1, s = met & 1 ? 1048576 : -1048576, xb = Math.round(s * M[3 * b + k]), xc = Math.round(s * M[3 * c + k]);
    lean = Math.abs(xc) > Math.abs(xb) ? c : b;
    nb = lean === c ? xc : xb;
    if (nb) { na = Math.round(s * M[3 * a + k]); nl = rootUp(na * na + nb * nb); }
  }
  return cutShort(to, way, from, way > 0 ? fdiv(Math.floor(near) - 2 * size[a], 2) : -fdiv(-Math.ceil(far), 2), na, nb, nl, lift);
}

/** The corners of the `poly` of `id`, with `pu` and `pv` the axes they lie in; undefined when it goes as its box. */
function outline(w: World, id: number, pl: Comp | undefined): number[] | undefined {
  if (!pl) return undefined;
  if (pl.pts === 'turned') return turnedBox(w, id) ? TURNED : undefined;
  const c = corners(pl.pts as string);
  pu = 0; pv = 1;
  return c.length ? c : undefined;
}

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

/** Does the polygon `c` at `at` overlap the box at `bp`? One that bends inwards does where a triangle of it does. */
function inside(c: number[], at: Comp, bp: Comp, bb: Comp): boolean {
  const x0 = 2 * ((bp.x as number) - (at.x as number)), y0 = 2 * ((bp.y as number) - (at.y as number));
  const x1 = x0 + 2 * (bb.w as number), y1 = y0 + 2 * (bb.h as number), s = parts(c);
  if (!s) return within(c, x0, y0, x1, y1);
  for (let i = 0; i < s.p.length; i++) if (within(s.p[i], x0, y0, x1, y1)) return true;
  return false;
}

// Two boxes as they stand, turned or not: the middle (doubled), the size, and the turn as in M.
const FA: number[] = new Array(15).fill(0), FB: number[] = new Array(15).fill(0);
const RR: number[] = new Array(9).fill(0), TA = [0, 0, 0];

/**
 * Fills `f` with the box of `id` as it stands. True when it stands turned: its `poly` says
 * `turned`, and its `quat` or (with none) its `rot` turns it. What is pushed stays its box.
 */
function frame(w: World, id: number, pl: Comp | undefined, f: number[]): boolean {
  const p = w.get(id, 'pos')!, b = w.get(id, 'box')!;
  for (let a = 0; a < 3; a++) { f[a] = 2 * (p[P[a]] as number) + (b[S[a]] as number); f[a + 3] = b[S[a]] as number; }
  for (let i = 0; i < 9; i++) f[6 + i] = i % 4 ? 0 : 1;
  if (!pl || pl.pts !== 'turned' || w.has(id, 'push')) return false;
  const q = w.get(id, 'quat'), rot = w.get(id, 'rot');
  if (q) {
    if (!turnOf(q, M)) return false;
    for (let i = 0; i < 9; i++) f[6 + i] = M[i];
    return true;
  }
  if (!rot || !rot.angle) return false;
  const k = rot.axis === 'x' ? 0 : rot.axis === 'y' ? 1 : 2, u = (k + 1) % 3, v = (k + 2) % 3;
  sinCos24(rot.angle as number, SC);
  f[6 + 4 * u] = f[6 + 4 * v] = SC[1] / 16777216;
  f[6 + 3 * v + u] = SC[0] / 16777216; f[6 + 3 * u + v] = -SC[0] / 16777216;
  return true;
}

/**
 * Do the boxes in FA and FB overlap? Not when they lie apart along an axis of the one, an
 * axis of the other, or one that is square to an edge of each (edges that run the same way
 * have none). Touching is not overlapping, as for boxes that are not turned.
 */
function cross(): boolean {
  for (let i = 0; i < 3; i++) {
    TA[i] = 0;
    for (let k = 0; k < 3; k++) TA[i] += (FB[k] - FA[k]) * FA[6 + 3 * k + i];
    for (let j = 0; j < 3; j++) {
      let r = 0;
      for (let k = 0; k < 3; k++) r += FA[6 + 3 * k + i] * FB[6 + 3 * k + j];
      RR[3 * i + j] = r;
    }
  }
  for (let i = 0; i < 3; i++) {
    let reach = FA[3 + i], tb = 0, back = FB[3 + i];
    for (let j = 0; j < 3; j++) { reach += FB[3 + j] * Math.abs(RR[3 * i + j]); tb += TA[j] * RR[3 * j + i]; back += FA[3 + j] * Math.abs(RR[3 * j + i]); }
    if (Math.abs(TA[i]) >= reach || Math.abs(tb) >= back) return false;
  }
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const r = RR[3 * i + j], i1 = (i + 1) % 3, i2 = (i + 2) % 3, j1 = (j + 1) % 3, j2 = (j + 2) % 3;
    if (1 - r * r < 1e-9) continue;
    const reach = FA[3 + i1] * Math.abs(RR[3 * i2 + j]) + FA[3 + i2] * Math.abs(RR[3 * i1 + j]) + FB[3 + j1] * Math.abs(RR[3 * i + j2]) + FB[3 + j2] * Math.abs(RR[3 * i + j1]);
    if (Math.abs(TA[i2] * RR[3 * i1 + j] - TA[i1] * RR[3 * i2 + j]) >= reach) return false;
  }
  return true;
}

/**
 * Do two entities with pos and box overlap? As boxes, unless one is `round` or a `poly`.
 * A circle is met by its centre and reach; a polygon meets the other's box. One whose `poly`
 * says `turned` is its box as its `rot` or `quat` turns it (a trigger, what a trigger looks
 * for, a rigid body as it has tumbled), and meets the other as a box, turned or not.
 */
function meets(w: World, a: number, b: number): boolean {
  const apoly = w.get(a, 'poly'), bpoly = w.get(b, 'poly');
  if ((apoly && apoly.pts === 'turned') || (bpoly && bpoly.pts === 'turned')) {
    const ta = frame(w, a, apoly, FA), tb = frame(w, b, bpoly, FB);
    if (ta || tb) return cross();
  }
  const ap = w.get(a, 'pos')!, ab = w.get(a, 'box')!, bp = w.get(b, 'pos')!, bb = w.get(b, 'box')!;
  if (!overlap(ap, ab, bp, bb)) return false;
  if (apoly) { const c = corners(apoly.pts as string); if (c.length && !inside(c, ap, bp, bb)) return false; }
  if (bpoly) { const c = corners(bpoly.pts as string); if (c.length && !inside(c, bp, ap, ab)) return false; }
  const ar = w.has(a, 'round'), br = w.has(b, 'round');
  if (!ar && !br) return true;
  let sum = 0;
  for (let i = 0; i < 2; i++) {
    const ac = 2 * (ap[P[i]] as number) + (ab[S[i]] as number), bc = 2 * (bp[P[i]] as number) + (bb[S[i]] as number);
    // From the centre of a circle to the other: its centre, or the nearest point of its box.
    const e = ar && br ? ac - bc : ar ? Math.max(0, 2 * (bp[P[i]] as number) - ac, ac - bc - (bb[S[i]] as number)) : Math.max(0, 2 * (ap[P[i]] as number) - bc, bc - ac - (ab[S[i]] as number));
    sum += e * e;
  }
  const reach = (ar ? Math.min(ab.w as number, ab.h as number) : 0) + (br ? Math.min(bb.w as number, bb.h as number) : 0);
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

// The sides of the triangle now looked at that are cuts through a polygon that bends inwards
// (`parts`): of the polygon in the way, and of the mover's. Nothing touches a cut but at its
// ends, so no stop is on one and none gives the way out.
let ocut = 0, mcut = 0;

/**
 * The same against a polygon with corners `c`. A box stops at the nearest the polygon comes
 * within the box's own span across the move. A circle stops where it first touches a side
 * (the side moved out by the radius) or a corner (the half chord, as above). What cannot be
 * had exactly is rounded towards the mover: a stop is never inside the polygon.
 */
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
      if (pb === qb || pa === qa || (ocut >> (i >> 1)) & 1 || !(Math.max(pb, qb) > s0 && Math.min(pb, qb) < s1)) continue;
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
    if (eb && s * eb * way < 0 && !((ocut >> (i >> 1)) & 1)) {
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
function stoppedShapes(to: number, way: number, cur: number[], size: number[], a: number, r: Block, mc: number[], oc: number[], lift?: boolean): number {
  const b = 1 - a, from = cur[a], ma = 2 * from, mb = 2 * cur[b], oa = 2 * r[a], ob = 2 * r[b], up = way > 0, s = a ? -1 : 1;
  let mlo = Infinity, mhi = -Infinity, olo = Infinity, ohi = -Infinity, m0 = Infinity, m1 = -Infinity;
  for (let i = 0; i < mc.length; i += 2) {
    const q = mb + mc[i + b], x = ma + mc[i + a];
    if (q < mlo) mlo = q;
    if (q > mhi) mhi = q;
    if (x < m0) m0 = x;
    if (x > m1) m1 = x;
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
      const lead = edge(mc, ma, mb, a, q, up, inward), le = found;
      const back = edge(oc, oa, ob, a, q, up, inward);
      const face = edge(oc, oa, ob, a, q, !up, inward), fe = found;
      o0 = Math.min(o0, back, face); o1 = Math.max(o1, back, face);
      const g = up ? face - lead : lead - face;
      if (g >= gap) continue;
      gap = g; na = -way; nb = 0; nl = 1;
      // A corner on a slanted side: the way out is that side's. Two flat faces, or two corners: straight back.
      for (let k = 0; k < 2; k++) {
        const e = k ? le : fe, of = k ? mc : oc;
        if (e < 0 || ((k ? mcut : ocut) >> (e >> 1)) & 1) continue;
        const j = (e + 2) % of.length, ea = of[j + a] - of[e + a], eb = of[j + b] - of[e + b];
        if (ea && eb) { na = s * eb; nb = -s * ea; nl = rootUp(ea * ea + eb * eb); break; }
      }
    }
  }
  // Behind the mover's middle: not in the way.
  if (up ? o0 + o1 <= m0 + m1 : o0 + o1 >= m0 + m1) return to;
  return cutShort(to, way, from, up ? from + fdiv(gap, 2) : from - fdiv(gap, 2), na, nb, nl, lift);
}

// Lists that are filled again for every stop: a move in two of three axes, what is in the way
// where it will be at the end of the tick, a box as a polygon, and the two of a move turned about.
const C2 = [0, 0], Z2 = [0, 0], CB = [0, 0], CS = [0, 0];
const R2: Block = [0, 0, 0, 0, 0, 0, 0], MB: Block = [0, 0, 0, 0, 0, 0, 0];
const BOX = [0, 0, 0, 0, 0, 0, 0, 0];

/**
 * Where the mover `id`, going `way` along `a` towards `to`, stops for `r`: by the outlines the
 * two have. The mover's is its circle or its named corners, in x and y; a solid that is shoved
 * goes by its corners or its box. Along the axis an outline does not lie in, it is met as a box,
 * and only where the two overlap as outlines. A polygon that bends inwards stops what any of
 * its triangles stops. At a box turned by `quat` the mover goes as its own box.
 */
function stop(id: number, to: number, way: number, cur: number[], size: number[], a: number, r: Block): number {
  const w = now.w, o = r[6], rounds = w.comps.get('round'), polys = w.comps.get('poly');
  const op = o >= 0 && polys ? polys.get(o) : undefined, free = !!op && op.pts === 'turned' && turned3(w, o);
  const oc = free ? undefined : outline(w, o, op);
  const u = oc ? pu : 0, v = oc ? pv : 1, flat = u === 0 && v === 1;
  const mr = !free && flat && !!rounds && rounds.has(id) && !w.has(id, 'solid'), rr = !free && !oc && o >= 0 && !!rounds && rounds.has(o);
  const mp = !free && flat && !mr && polys ? polys.get(id) : undefined;
  const mc = mp && mp.pts !== 'turned' && corners(mp.pts as string).length ? corners(mp.pts as string) : undefined;
  if (!free && !oc && !mc && !mr && !rr) {
    const t = stopped(to, way, cur, size, a, r);
    if (t !== to) bent = false;
    return t;
  }
  // A solid that moves has moved already (sim.ts): what lands on it lands where it now is,
  // and what it carries stays where it stood on it. A polygon that has come up under the
  // body it carries, moving or turning, lifts it.
  let lift = false;
  if ((oc || free) && a === 1 && way > 0) {
    const ov = w.get(o, 'vel'), q = free ? w.get(o, 'quat')! : undefined;
    if ((ov && (ov.x || ov.y || ov.z)) || (q ? q.sx || q.sy || q.sz : w.get(o, 'rot')?.spin)) {
      const ride = w.get(id, 'body')?.ride;
      lift = !!ride && w.ids.get(ride as string) === o;
    }
  }
  if (free) {
    const t = stoppedTurned(to, way, cur, size, a, lift);
    if (t !== to) { bent = true; across = lean; }
    return t;
  }
  const os = oc && oc !== TURNED ? parts(oc) : null, ms = mc ? parts(mc) : null;
  if (!os && !ms) return against(to, way, cur, size, a, r, oc, mc, mr, rr, u, v, lift);
  for (let i = 0, m = ms ? ms.p.length : 1; i < m; i++) for (let j = 0, n = os ? os.p.length : 1; j < n; j++) {
    mcut = ms ? ms.in[i] : 0; ocut = os ? os.in[j] : 0;
    to = against(to, way, cur, size, a, r, os ? os.p[j] : oc, ms ? ms.p[i] : mc, mr, rr, u, v, lift);
  }
  mcut = ocut = 0;
  return to;
}

/** The same for one convex outline of each: `oc` of what is in the way (in the axes `u` and `v`), `mc` of the mover. */
function against(to: number, way: number, cur: number[], size: number[], a: number, rb: Block, oc: number[] | undefined, mc: number[] | undefined, mr: boolean, rr: boolean, u: number, v: number, lift: boolean): number {
  const flat = u === 0 && v === 1, o = rb[6];
  let t: number;
  if (a !== u && a !== v) {
    if (oc && !within(oc, 2 * (cur[u] - rb[u]), 2 * (cur[v] - rb[v]), 2 * (cur[u] + size[u] - rb[u]), 2 * (cur[v] + size[v] - rb[v]))) return to;
    if (mc && !within(mc, 2 * (rb[u] - cur[u]), 2 * (rb[v] - cur[v]), 2 * (rb[u] + rb[u + 3] - cur[u]), 2 * (rb[v] + rb[v + 3] - cur[v]))) return to;
    t = stopped(to, way, cur, size, a, rb);
    if (t !== to) bent = false;
    return t;
  }
  const ai = a === u ? 0 : 1;
  let c2 = cur, s2 = size, r2 = rb;
  if (!flat) {
    C2[0] = cur[u]; C2[1] = cur[v]; Z2[0] = size[u]; Z2[1] = size[v];
    R2[0] = rb[u]; R2[1] = rb[v]; R2[3] = rb[u + 3]; R2[4] = rb[v + 3]; R2[6] = o;
    c2 = C2; s2 = Z2; r2 = R2;
  }
  if (mc && rr) {
    // The circle as the mover, the other way: how far it could go is how far this one can.
    CB[0] = r2[0]; CB[1] = r2[1]; CS[0] = r2[3]; CS[1] = r2[4]; MB[0] = c2[0]; MB[1] = c2[1];
    const cuts = ocut;
    ocut = mcut;
    t = cur[a] - (stoppedPoly(r2[ai] - (to - cur[a]), -way, CB, CS, ai, MB, true, mc) - r2[ai]);
    ocut = cuts;
  } else if (mc) {
    let against = oc;
    if (!against) { BOX[2] = BOX[4] = 2 * r2[3]; BOX[5] = BOX[7] = 2 * r2[4]; against = BOX; }
    t = stoppedShapes(to, way, c2, s2, ai, r2, mc, against, lift);
  } else if (oc) t = stoppedPoly(to, way, c2, s2, ai, r2, mr, oc, lift);
  else t = stoppedRound(to, way, c2, s2, ai, r2, mr, rr);
  if (t !== to) { bent = true; across = a === u ? v : u; }
  return t;
}

/**
 * After a stop along `a`. A round mover with `bounce` (`bn`) that met an outline: what speed it
 * had towards the thing is taken away, and `keep` of that is given back the other way unless it
 * was slower than `rest`. What it had along the thing stays, so it slides off a corner and
 * down a slope. True when the speed was dealt with here.
 */
function turn(id: number, v: Comp, a: number, bn: Comp | undefined, rest: number): boolean {
  live = bent;
  if (bent) { KEPT[0] = N[0]; KEPT[1] = N[1]; KEPT[2] = N[2]; keptAcross = across; }
  if (!bn || !bent || !now.w.has(id, 'round')) return false;
  const pa = P[a], pb = P[across], va = v[pa] as number, vb = v[pb] as number, len = N[2];
  const into = (va * N[0] + vb * N[1]) / len;
  if (into >= 0) return true;
  const k = (-into > rest ? 1 + (bn.keep as number) / 65536 : 1) * into / len;
  v[pa] = Math.round(va - k * N[0]) | 0;
  v[pb] = Math.round(vb - k * N[1]) | 0;
  return true;
}

/**
 * After that stop, for a mover the keys walk (`ctrl`) where gravity does not pull it along
 * the thing: what was left of the move goes on along the slanted side or round the corner it
 * met, first across (away from the thing), then along. Where it ends on `a`; `cur` is moved.
 */
function slide(id: number, cur: number[], size: number[], a: number, to: number, free: number): number {
  if (!live) return to;
  live = false;
  const w = now.w, b = keptAcross, g = [w.gx, w.gy, w.gz];
  if (!KEPT[0] || !KEPT[1] || !w.has(id, 'ctrl') || (w.has(id, 'body') && (g[a] || g[b]))) return to;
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
  const at: number[] = [];
  if (disc) for (let i = 0; i < 32; i++) at.push(bw + Math.min(bw, bh) * Math.cos((i * Math.PI) / 16), bh + Math.min(bw, bh) * Math.sin((i * Math.PI) / 16));
  else at.push(...c);
  const n = at.length / 2, out: string[] = [];
  // OBJ has y up: the corners are written with y from the bottom of the box.
  for (let z = 0; z < 2; z++) for (let i = 0; i < n; i++) out.push(`v ${at[2 * i]} ${2 * bh - at[2 * i + 1]} ${z}`);
  out.push(`v 0 0 0`, `v ${2 * bw} ${2 * bh} 1`);
  const ring = [...Array(n).keys()], cuts = disc ? null : parts(c);
  // The two ends: one face each, or the triangles of a polygon that bends inwards.
  if (cuts) for (let i = 0; i < cuts.ix.length; i += 3) {
    const [j, k, l] = [cuts.ix[i], cuts.ix[i + 1], cuts.ix[i + 2]];
    out.push(`f ${j + 1} ${k + 1} ${l + 1}`, `f ${l + 1 + n} ${k + 1 + n} ${j + 1 + n}`);
  } else out.push(`f ${ring.map((i) => i + 1).join(' ')}`, `f ${ring.map((i) => 2 * n - i).join(' ')}`);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; out.push(`f ${j + 1} ${i + 1} ${i + 1 + n} ${j + 1 + n}`); }
  to.addMesh(name, out.join('\n'));
  return name;
}

/**
 * For a physics backend (floats are fine there too): the outline of a `poly` as convex pieces,
 * each the corners of one in x and y from the corner of the box, in units. Undefined for
 * what goes as its box.
 */
function hull(w: World, id: number): number[][] | undefined {
  const pl = w.get(id, 'poly'), c = pl ? corners(pl.pts as string) : [];
  if (!c.length) return undefined;
  return (parts(c)?.p ?? [c]).map((p) => p.map((x) => x / 131072));
}

round.meets = meets;
round.hull = hull;
round.stop = stop;
round.turn = turn;
round.slide = slide;
round.grow = grow;
round.mesh = mesh;
