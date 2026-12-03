// Outlines that are not boxes. `round`: the circle inside the entity's box. `poly`: the convex
// polygon its corners name, or (`poly turned`) the box of a solid as its `rot` turns it.
// For blocking and for overlap. A circle and named corners lie in x and y; a turned box
// lies across the axis it is turned about.
//
// A part of its own: loaded when a game has something round or a poly, others do not carry it.
// Whole numbers only. Lengths are doubled so that a centre is a whole number too, and a
// root is rounded up, so the same sums give the same stop on every machine.
import { fdiv, isqrt, parseFx, sinCos24, tickShare } from './fx.ts';
import { buildIndex, now, overlap, reach, round, stopped } from './sim.ts';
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
  if (cut.size > 4096) cut.clear();
  cut.set(pts, c);
  return c;
}

// The box of a solid as its `rot` turns it: the two axes it lies in, its corners (doubled, from
// the corner of the box that holds them), and that box.
let pu = 0, pv = 1;
const TURNED = [0, 0, 0, 0, 0, 0, 0, 0], HOLD = [0, 0, 0, 0];
const SC: [number, number] = [0, 0];

/**
 * Fills the above for a solid whose `poly` says `turned`. False when it stands as its box: no
 * `rot`, or one at 0, or not a solid. A crate that is pushed stays its box as well.
 */
function turnedBox(w: World, id: number, zone?: boolean): boolean {
  const rot = w.get(id, 'rot');
  if (!rot || !rot.angle || !(zone || w.has(id, 'solid')) || w.has(id, 'push')) return false;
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

/** In the index a turned solid has the box that holds it turned, so that what comes near it finds it. */
function grow(w: World, id: number, r: Block): void {
  const pl = w.comps.get('poly')?.get(id);
  if (!pl || pl.pts !== 'turned' || !turnedBox(w, id)) return;
  r[pu] = HOLD[0]; r[pv] = HOLD[1]; r[pu + 3] = HOLD[2]; r[pv + 3] = HOLD[3];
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

/** Does the polygon `c` at `at` overlap the box at `bp`? */
function inside(c: number[], at: Comp, bp: Comp, bb: Comp): boolean {
  const x0 = 2 * ((bp.x as number) - (at.x as number)), y0 = 2 * ((bp.y as number) - (at.y as number));
  return within(c, x0, y0, x0 + 2 * (bb.w as number), y0 + 2 * (bb.h as number));
}

/**
 * Do two entities with pos and box overlap? As boxes, unless one is `round` or a `poly`.
 * A circle is met by its centre and reach; a polygon meets the other's box. A box that stands
 * turned (`poly turned` with a `rot`: a zone as well as a solid) is met as it stands, by the
 * other's box as written; of two that stand turned, the first is the one turned.
 */
function meets(w: World, a: number, b: number): boolean {
  const ap = w.get(a, 'pos')!, ab = w.get(a, 'box')!, bp = w.get(b, 'pos')!, bb = w.get(b, 'box')!;
  const apoly = w.get(a, 'poly'), bpoly = w.get(b, 'poly');
  const t = apoly && apoly.pts === 'turned' && turnedBox(w, a, true) ? a : bpoly && bpoly.pts === 'turned' && turnedBox(w, b, true) ? b : -1;
  if (t >= 0) {
    const tp = t === a ? ap : bp, tb = t === a ? ab : bb, op = t === a ? bp : ap, ob = t === a ? bb : ab, k = 3 - pu - pv;
    const u0 = (op[P[pu]] as number) - HOLD[0], v0 = (op[P[pv]] as number) - HOLD[1], su = ob[S[pu]] as number, sv = ob[S[pv]] as number;
    // Along the axis it is turned about, and by the box that holds it turned, as boxes; then by its sides.
    if (!((op[P[k]] as number) < (tp[P[k]] as number) + (tb[S[k]] as number) && (tp[P[k]] as number) < (op[P[k]] as number) + (ob[S[k]] as number))) return false;
    if (!(u0 < HOLD[2] && u0 + su > 0 && v0 < HOLD[3] && v0 + sv > 0)) return false;
    return within(TURNED, 2 * u0, 2 * v0, 2 * (u0 + su), 2 * (v0 + sv));
  }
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
      if (pb === qb || pa === qa || !(Math.max(pb, qb) > s0 && Math.min(pb, qb) < s1)) continue;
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
    if (eb && s * eb * way < 0) {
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
        if (e < 0) continue;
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
 * and only where the two overlap as outlines.
 */
function stop(id: number, to: number, way: number, cur: number[], size: number[], a: number, r: Block): number {
  const w = now.w, o = r[6], rounds = w.comps.get('round'), polys = w.comps.get('poly');
  const oc = o >= 0 && polys ? outline(w, o, polys.get(o)) : undefined;
  const u = oc ? pu : 0, v = oc ? pv : 1, flat = u === 0 && v === 1;
  const mr = flat && !!rounds && rounds.has(id) && !w.has(id, 'solid'), rr = !oc && o >= 0 && !!rounds && rounds.has(o);
  const mp = flat && !mr && polys ? polys.get(id) : undefined;
  const mc = mp && mp.pts !== 'turned' && corners(mp.pts as string).length ? corners(mp.pts as string) : undefined;
  let t: number;
  if (!oc && !mc && !mr && !rr) t = stopped(to, way, cur, size, a, r);
  else {
    // A solid that moves has moved already (sim.ts): what lands on it lands where it now is,
    // and what it carries stays where it stood on it. A polygon that has come up under the
    // body it carries, moving or turning, lifts it.
    const rb = r;
    let lift = false;
    if (oc && a === 1 && way > 0) {
      const ov = w.get(o, 'vel');
      if ((ov && (ov.x || ov.y || ov.z)) || w.get(o, 'rot')?.spin) {
        const ride = w.get(id, 'body')?.ride;
        lift = !!ride && w.ids.get(ride as string) === o;
      }
    }
    if (a !== u && a !== v) {
      if (oc && !within(oc, 2 * (cur[u] - rb[u]), 2 * (cur[v] - rb[v]), 2 * (cur[u] + size[u] - rb[u]), 2 * (cur[v] + size[v] - rb[v]))) return to;
      if (mc && !within(mc, 2 * (rb[u] - cur[u]), 2 * (rb[v] - cur[v]), 2 * (rb[u] + rb[u + 3] - cur[u]), 2 * (rb[v] + rb[v + 3] - cur[v]))) return to;
      t = stopped(to, way, cur, size, a, rb);
    } else {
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
        t = cur[a] - (stoppedPoly(r2[ai] - (to - cur[a]), -way, CB, CS, ai, MB, true, mc) - r2[ai]);
      } else if (mc) {
        let against = oc;
        if (!against) { BOX[2] = BOX[4] = 2 * r2[3]; BOX[5] = BOX[7] = 2 * r2[4]; against = BOX; }
        t = stoppedShapes(to, way, c2, s2, ai, r2, mc, against, lift);
      } else if (oc) t = stoppedPoly(to, way, c2, s2, ai, r2, mr, oc, lift);
      else t = stoppedRound(to, way, c2, s2, ai, r2, mr, rr);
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
  const ring = [...Array(n).keys()];
  out.push(`f ${ring.map((i) => i + 1).join(' ')}`, `f ${ring.map((i) => 2 * n - i).join(' ')}`);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; out.push(`f ${j + 1} ${i + 1} ${i + 1 + n} ${j + 1 + n}`); }
  to.addMesh(name, out.join('\n'));
  return name;
}

// The solids with an outline that move, lowest id first, as of the tick and world they were listed for.
const MOVED: number[] = [], AHEAD = [0, 0, 0], TURN = [0, 0, 0], AT: Block = [0, 0, 0, 0, 0, 0, 0];
let listed: World | undefined, listedAt = -1;
const OUTLINES = ['poly', 'round'];

/**
 * Before a mover goes. What it rides, when that is a solid that stands turned and spins (a
 * turntable about y, a plank that tips about x or z), takes it round with it: this tick's share
 * of the turn about the middle of the thing, along the ground added to `d`, up or down gone at
 * once. And what a moving outline (`poly`, `round`) came into this tick goes ahead of it: from
 * where the mover would be had it gone along with the solid, back to where it is, it stops at
 * the outline; where there is no room for that the solid is stopped, as a box is in step. What
 * rides the solid is carried by it, not pushed.
 */
function shift(id: number, cur: number[], size: number[], d: number[]): void {
  const w = now.w, k = w.tick % w.hz, ride = w.get(id, 'body')?.ride, on = ride ? w.ids.get(ride as string) : undefined;
  const rot = on === undefined ? undefined : w.get(on, 'rot');
  if (rot && rot.spin && w.gy && w.has(on!, 'solid') && w.get(on!, 'poly')?.pts === 'turned') {
    const p = w.get(on!, 'pos')!, b = w.get(on!, 'box')!, about = rot.axis === 'x' ? 0 : rot.axis === 'y' ? 1 : 2, u = (about + 1) % 3, v = (about + 2) % 3;
    sinCos24(tickShare(rot.spin as number, k, w.hz), SC);
    // From the middle of the thing to the middle of the rider (where the thing's own move takes that),
    // doubled so both are whole numbers; the two axes it is turned in, as `turnedBox` has them.
    const ru = 2 * (cur[u] + d[u] - (p[P[u]] as number)) + size[u] - (b[S[u]] as number), rv = 2 * (cur[v] + d[v] - (p[P[v]] as number)) + size[v] - (b[S[v]] as number);
    TURN[u] = Math.round((ru * SC[1] - rv * SC[0]) / 16777216 - ru) >> 1;
    TURN[v] = Math.round((ru * SC[0] + rv * SC[1]) / 16777216 - rv) >> 1;
    TURN[about] = 0;
    // Along the ground it is added to its move. Up or down (a plank that tips) it goes at once, as on a lift.
    d[0] += TURN[0]; d[2] += TURN[2];
    if (TURN[1]) cur[1] = reach(id, cur, size, 1, (cur[1] + TURN[1]) | 0, TURN[1]);
  }
  if (listed !== w || listedAt !== w.tick) {
    listed = w; listedAt = w.tick;
    let n = 0;
    for (const name of OUTLINES) for (const sid of w.comps.get(name)?.keys() ?? []) {
      const v = w.get(sid, 'vel');
      if (!v || !(v.x || v.y || v.z) || !w.has(sid, 'solid') || !w.has(sid, 'box') || w.has(sid, 'push') || (n && MOVED.lastIndexOf(sid, n - 1) >= 0)) continue;
      let i = n++;
      for (; i > 0 && MOVED[i - 1] > sid; i--) MOVED[i] = MOVED[i - 1];
      MOVED[i] = sid;
    }
    MOVED.length = n;
  }
  for (let m = 0; m < MOVED.length; m++) {
    const sid = MOVED[m];
    if (sid === id || sid === on) continue;
    const sp = w.get(sid, 'pos')!, sb = w.get(sid, 'box')!, sv = w.get(sid, 'vel')!, r = AT;
    for (let a = 0; a < 3; a++) { r[a] = sp[P[a]] as number; r[a + 3] = sb[S[a]] as number; }
    r[6] = sid;
    grow(w, sid, r);
    for (let a = 0; a < 3; a++) {
      const by = sv[P[a]] ? tickShare(sv[P[a]] as number, k, w.hz) : 0;
      if (!by || !(cur[0] < r[0] + r[3] && r[0] < cur[0] + size[0] && cur[1] < r[1] + r[4] && r[1] < cur[1] + size[1] && cur[2] < r[2] + r[5] && r[2] < cur[2] + size[2])) continue;
      AHEAD[0] = cur[0]; AHEAD[1] = cur[1]; AHEAD[2] = cur[2]; AHEAD[a] = cur[a] + by;
      const t = stop(id, cur[a], -by, AHEAD, size, a, r);
      if (by > 0 ? t > cur[a] : t < cur[a]) {
        // As step does for a box: where the mover is caught against something solid, the solid is
        // stopped by it. It goes back to where the two touch (its box here too) and loses its speed
        // that way, or turns round if it paces along it; the solids are indexed again.
        const back = (cur[a] = reach(id, cur, size, a, t, by)) - t;
        if (!back) continue;
        sp[P[a]] = (sp[P[a]] as number) + back;
        r[a] += back;
        sv[P[a]] = w.get(sid, 'pace')?.axis === P[a] ? -(sv[P[a]] as number) : 0;
        buildIndex(w, now.index.ids, now.index);
      }
    }
  }
}

round.meets = meets;
round.shift = shift;
round.stop = stop;
round.turn = turn;
round.slide = slide;
round.grow = grow;
round.mesh = mesh;
