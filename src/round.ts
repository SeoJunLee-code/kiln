// Outlines that are not boxes. `round`: the circle inside the entity's box. `poly`: the convex
// polygon its corners name. For blocking and for overlap, in x and y.
//
// A part of its own: loaded when a game has something round or a poly, others do not carry it.
// Whole numbers only. Lengths are doubled so that a centre is a whole number too, and a
// root is rounded up, so the same sums give the same stop on every machine.
import { fdiv, isqrt, parseFx } from './fx.ts';
import { overlap, round } from './sim.ts';
import type { Block } from './sim.ts';
import type { Comp, World } from './world.ts';

const P = ['x', 'y'], S = ['w', 'h'];

/** The least whole number whose square is not under `n`. */
const rootUp = (n: number): number => { const r = isqrt(n); return r * r < n ? r + 1 : r; };

/**
 * What the last stop that cut a move short met: the way from it to the mover, along the
 * move and across it, and how long that is. `turn` reads it.
 */
const N = [0, 0, 1];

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

/** Does the polygon `c` at `at` overlap the box at `bp`? Not when one of its sides has the whole box outside it. */
function inside(c: number[], at: Comp, bp: Comp, bb: Comp): boolean {
  const x0 = 2 * ((bp.x as number) - (at.x as number)), y0 = 2 * ((bp.y as number) - (at.y as number)), x1 = x0 + 2 * (bb.w as number), y1 = y0 + 2 * (bb.h as number);
  for (let i = 0; i < c.length; i += 2) {
    const j = (i + 2) % c.length, nx = c[j + 1] - c[i + 1], ny = c[i] - c[j];
    // The corner of the box that is furthest in.
    if (((nx > 0 ? x0 : x1) - c[i]) * nx + ((ny > 0 ? y0 : y1) - c[i + 1]) * ny >= 0) return false;
  }
  return true;
}

/**
 * Do two entities with pos and box overlap? As boxes, unless one is `round` or a `poly`.
 * A circle is met by its centre and reach; a polygon meets the other's box.
 */
function meets(w: World, a: number, b: number): boolean {
  const ap = w.get(a, 'pos')!, ab = w.get(a, 'box')!, bp = w.get(b, 'pos')!, bb = w.get(b, 'box')!;
  if (!overlap(ap, ab, bp, bb)) return false;
  const apoly = w.get(a, 'poly'), bpoly = w.get(b, 'poly');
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

/** The stop at `stop` if that is before `to`, never behind where the mover is; what it met is kept for `turn`. */
function cutShort(to: number, way: number, from: number, stop: number, na: number, nb: number, len: number): number {
  const res = way > 0 ? Math.min(to, Math.max(stop, from)) : Math.max(to, Math.min(stop, from));
  if (res !== to) { N[0] = na; N[1] = nb; N[2] = len; }
  return res;
}

/**
 * `stopped` when the mover (`mr`) or what is in its way (`rr`) is round, for a move
 * along x or y. The circle meets a flat side as a box would; past the end of a side it
 * meets the corner, or the other circle, later by the half chord at that height, or not
 * at all. The root is rounded up: a stop is never inside the other shape.
 */
function stoppedRound(to: number, way: number, cur: number[], size: number[], a: number, r: Block, mr: boolean, rr: boolean, pts?: string): number {
  if (pts) {
    const c = corners(pts);
    if (c.length) return stoppedPoly(to, way, cur, size, a, r, mr, c);
  }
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
function stoppedPoly(to: number, way: number, cur: number[], size: number[], a: number, r: Block, mr: boolean, c: number[]): number {
  const b = 1 - a, from = cur[a], oa = 2 * r[a], ob = 2 * r[b], n = c.length;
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
    return cutShort(to, way, from, way > 0 ? fdiv(near - 2 * size[a], 2) : -fdiv(-far, 2), -way, 0, 1);
  }
  const R = Math.min(size[0], size[1]), ca = 2 * from + size[a], cb = 2 * cur[b] + size[b];
  // In (along, across) the corners go round the other way when along is y.
  const s = a ? -1 : 1;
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
  return cutShort(to, way, from, way > 0 ? fdiv(best - size[a], 2) : -fdiv(size[a] - best, 2), na, nb, nl);
}

/**
 * A round mover's speed after the stop just made along `a`: what it had towards the thing it
 * met is taken away, and `keep` of that is given back the other way unless it was slower than
 * `rest`. What it had along the thing stays, so it slides off a corner and down a slope.
 */
function turn(v: Comp, a: number, keep: number, rest: number): void {
  const va = v[P[a]] as number, vb = v[P[1 - a]] as number, len = N[2];
  const into = (va * N[0] + vb * N[1]) / len;
  if (into >= 0) return;
  const k = (-into > rest ? 1 + keep / 65536 : 1) * into / len;
  v[P[a]] = Math.round(va - k * N[0]) | 0;
  v[P[1 - a]] = Math.round(vb - k * N[1]) | 0;
}

round.meets = meets;
round.stop = stoppedRound;
round.turn = turn;
