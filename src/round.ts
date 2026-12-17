// Outlines that are not boxes. `round`: the circle inside the entity's box (on a box that is not
// square, a capsule). `poly`: the polygon its corners name. Both lie in x and y. A box that its `rot` or `quat`
// turns (`poly turned`, or a turned box something meets) is src/turnbox.ts, which this builds on: what is met there
// against a box turned any way is met here against a circle or named corners, and turnbox.ts asks this (`ext`)
// where one of the two is round or a polygon.
//
// A part of its own: loaded when a game has something round or a poly (it brings turnbox.ts), others do not carry it.
// Whole numbers only. Lengths are doubled so that a centre is a whole number too, and a
// root is rounded up, so the same sums give the same stop on every machine.
import { fdiv, parseFx, sinCos24 } from './fx.ts';
import { now, reach, round, stopped } from './sim.ts';
import type { Block } from './sim.ts';
import type { Comp, World } from './world.ts';
import { AH, AM, AU, BOX, BP, CB, CS, HA, HB, HOLD, MB, N, P, SC, TURNED, across, at, bent, cutShort, cuts, ext, lifts, met, mseam, pieces, polyOf, quatBox, rootUp, seam, seams, stoppedPoly, stoppedShapes, touches, turnedBox, whole } from './turnbox.ts';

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
// A circle is met as the polygon of RING sides around it: its corners as cos and sin of each (2^24), and of half a side's turn.
const RING = 32, RC: number[] = [], HALF: [number, number] = [0, 0];
for (let i = 0; i < RING; i++) { sinCos24(i * ((360 / RING) * 65536), SC); RC.push(SC[1], SC[0]); }
sinCos24((180 / RING) * 65536, HALF);

/** Puts the corners of a circle (middle cx, cy and radius, doubled, from the mover's middle) in BP: how many numbers. */
function ring(cx: number, cy: number, rad: number): number {
  // Its corners rounded away from its middle: the polygon holds the whole circle.
  const bn = 2 * RING;
  for (let i = 0; i < bn; i += 2) {
    const dx = (rad * RC[i]) / HALF[1], dy = (rad * RC[i + 1]) / HALF[1];
    BP[i] = cx + (dx > 0 ? Math.ceil(dx) : Math.floor(dx)); BP[i + 1] = cy + (dy > 0 ? Math.ceil(dy) : Math.floor(dy));
  }
  while (BP.length > bn) BP.pop();
  return bn;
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

/**
 * Across z, the turned mover beside the circle `r`: the shadow of the mover beside it, against the circle, exactly as a
 * polygon that moves meets one (in `stop`: the circle the mover, the other way). `to` where no part of it is there.
 */
function beside(cur: number[], r: Block, to: number, way: number, a: number): number {
  shade(cur, 2 * r[2], 2 * (r[2] + r[5]));
  if (!HULL.length) return to;
  CB[0] = r[0]; CB[1] = r[1]; CS[0] = r[3]; CS[1] = r[4]; MB[0] = cur[0]; MB[1] = cur[1];
  seams(undefined, mseam);
  return cur[a] - (stoppedPoly(r[a] - (to - cur[a]), -way, CB, CS, a, MB, true, HULL) - r[a]);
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
  seams(o.s, m.s);
  if (o.k === 2) return m.k === 2 ? stoppedShapes(to, way, CP, a, RP, m.c, o.c, lift) : stoppedPoly(to, way, CP, ZP, a, RP, m.k === 1, o.c, lift);
  if (m.k === 2) {
    if (o.k === 0) {
      BOX[2] = BOX[4] = 2 * RP[3]; BOX[5] = BOX[7] = 2 * RP[4]; seams(undefined, m.s);
      return stoppedShapes(to, way, CP, a, RP, m.c, BOX, lift);
    }
    // The circle as the mover, the other way: how far it could go is how far this one can.
    CB[0] = RP[0]; CB[1] = RP[1]; CS[0] = RP[3]; CS[1] = RP[4]; MB[0] = CP[0]; MB[1] = CP[1]; seams(m.s, m.s);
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
  seams(undefined, undefined);
  if (t !== to) met(true, 1 - a);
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

/** Does the polygon whose corners `pts` names, standing at `at`, overlap the box `o`? One that names none is its box. */
function inside(pts: string, at: Block, o: Block): boolean {
  const c = corners(pts), x0 = 2 * (o[0] - at[0]), y0 = 2 * (o[1] - at[1]);
  return !c.length || touches(c, x0, y0, x0 + 2 * o[3], y0 + 2 * o[4]);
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
 * `stoppedPoly` (turnbox.ts) for a round mover: it stops where it first touches a side (the side moved out by the
 * radius) or a corner (the half chord, as in `stoppedRound`). Rounded towards the mover: never inside the polygon.
 */
function roll(to: number, way: number, cur: number[], size: number[], a: number, r: Block, c: number[], lift?: boolean): number {
  const b = 1 - a, from = cur[a], oa = 2 * r[a], ob = 2 * r[b], n = c.length;
  // In (along, across) the corners go round the other way when along is y.
  const s = a ? -1 : 1;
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

/** Do the boxes HA and HB (turnbox.ts `meets`), one round (`ar`, `br`), overlap? A circle is met by its centre and reach. */
function circles(ar: boolean, br: boolean): boolean {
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
 * After a stop along `a`. A round mover with `bounce` (`bn`) that met an outline: what speed it
 * had towards the thing is taken away, and `keep` of that is given back the other way unless it
 * was slower than `rest`. What it had along the thing stays, so it slides off a corner and
 * down a slope. True: the speed was dealt with here.
 */
function bounce(id: number, v: Comp, a: number, bn: Comp, rest: number, cur: number[], size: number[], to: number): boolean {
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
    met(false, across);
    if (reach(id, WP, size, x, want, go) === want) continue;
    // The way out of what the probe met, on a and b: an outline's, if it lies across them, or a box's flat face.
    if (!bent) { WN[x] = -go; WN[y] = 0; }
    else if (across === y) { WN[x] = N[0]; WN[y] = N[1]; }
    else continue;
    // Not the same line as the first, and the new speed goes into it.
    if (n0 * WN[b] - n1 * WN[a] !== 0 && ta * WN[a] + tb * WN[b] < 0) hit = true;
  }
  N[0] = n0; N[1] = n1; N[2] = n2; met(bt, ac);
  return hit;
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

// A part's grow (turnbox.ts asks it of one met by parts) and overlap.
/*capsule*/ext.grown = (w: World, id: number, r: Block, loose?: boolean): boolean => {
  if (cut2(w, id, PT, false, !!loose) < 0) return false;
  r[0] += KX; r[1] += KY; r[3] = KW; r[4] = KH;
  return true;
};
ext.byParts = (w: World, a: number, b: number): boolean | undefined => {
  if (!(fresh(w, a) || fresh(w, b))) return;
  const n1 = cut2(w, a, PM, false, true), x1 = 2 * (at(w.get(a, 'pos')!, 0) + KX), y1 = 2 * (at(w.get(a, 'pos')!, 1) + KY);
  const n2 = cut2(w, b, PO, false, true), x2 = 2 * (at(w.get(b, 'pos')!, 0) + KX), y2 = 2 * (at(w.get(b, 'pos')!, 1) + KY);
  if (n1 >= 0 && n2 >= 0) return partsMeet(n1, x1, y1, n2, x2, y2);
};
Object.assign(ext, { fresh, partStop });/*/capsule*/
Object.assign(ext, { corners, cutUp, ring, beside, roll, rounded: stoppedRound, inside, circles, bounce });
round.mesh = mesh;
round.parts = (pts: string): number[][] => pieces(corners(pts));
