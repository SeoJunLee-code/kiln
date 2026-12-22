// Boxes that a `rot` or `quat` turns, met as turned (since 2026-12-16, as Godot turns a shape with its node): what
// stands still or is carried goes as if it said `poly turned`. A box turned by `rot` lies across the axis it is turned
// about, one turned by `quat` any way at all. For blocking, for overlap, for what a spinning solid sweeps aside and
// carries. Also what src/round.ts (circles and polygons by their corners) builds on: where one of the two that meet
// is round or a polygon, this asks round.ts through `ext`, which round.ts fills when it loads.
//
// A part of its own (2026-12-17): loaded when a game has a turned box that something meets as turned (src/build.ts
// `turnedMet`), or with round.ts. A game with turned boxes and nothing round and no polygon carries this alone.
// Whole numbers only. Lengths are doubled so that a centre is a whole number too, and a
// root is rounded up, so the same sums give the same stop on every machine. (A box turned by
// `quat` is worked out with sums, products and quotients of whole numbers that may outgrow
// 2^53: those round the same way on every machine too, and its stops keep a unit clear.)
import { fdiv, isqrt, sinCos24, tickShare } from './fx.ts';
import { ask, find, now, reach, reindex, round, spinQuat, stopped } from './sim.ts';
/*pass*/import { lets } from './sim.ts';/*/pass*/
import { schemaOf } from './store.ts';
import type { Table } from './store.ts';
import type { Block } from './sim.ts';
import type { Comp, World } from './world.ts';

/**
 * What round.ts does where something is round or a polygon by its corners, filled in when it loads. Each is asked
 * only where the world has such a thing: one a turned box alone never reaches.
 */
export const ext: {
  /** The corners a `poly` names (round.ts `corners`). */
  corners?: (pts: string) => number[];
  /** Cuts a polygon that bends inwards into convex pieces and keeps them in `whole` and `cuts`. */
  cutUp?: (c: number[]) => number[][];
  /** Puts a circle's polygon of 32 sides (middle cx, cy and radius doubled, from the mover's middle) in BP: how many numbers. */
  ring?: (cx: number, cy: number, rad: number) => number;
  /** The turned mover beside a circle across z, the circle `r`: where it stops (`to` where it does not). */
  beside?: (cur: number[], r: Block, to: number, way: number, a: number) => number;
  /** `stoppedPoly` for a round mover. */
  roll?: (to: number, way: number, cur: number[], size: number[], a: number, r: Block, c: number[], lift?: boolean) => number;
  /** A stop where one of the two is round (`stoppedRound`). */
  rounded?: (to: number, way: number, cur: number[], size: number[], a: number, r: Block, mr: boolean, rr: boolean) => number;
  /** Does the polygon `pts` names, at `at`, overlap the box `o`? */
  inside?: (pts: string, at: Block, o: Block) => boolean;
  /** Do the boxes HA and HB, of which `ar` or `br` is round, overlap as circle and box or two circles? */
  circles?: (ar: boolean, br: boolean) => boolean;
  /** The speed of a round mover with `bounce` after a stop (`turn`). */
  bounce?: (id: number, v: Comp, a: number, bn: Comp, rest: number, cur: number[], size: number[], to: number) => boolean;
  /** Whether `id` is met by parts (round.ts `fresh`). */
  fresh?: (w: World, id: number, turned?: boolean) => boolean;
  /** `stop` by parts; NaN where they cannot say. */
  partStop?: (w: World, id: number, o: number, to: number, way: number, cur: number[], size: number[], a: number, r: Block) => number;
  /** `grow` for one met by parts. */
  grown?: (w: World, id: number, r: Block, loose?: boolean) => boolean;
  /** `meets` by parts: undefined where neither is met by parts or they cannot say. */
  byParts?: (w: World, a: number, b: number) => boolean | undefined;
} = {};

export const P = ['x', 'y', 'z'], S = ['w', 'h', 'd'];
// A place's or a size's value along axis `i`, read by name: in a loop that runs every tick, `p[P[i]]` (a keyed
// load) makes a new number each time where the field has held a number that is no small integer.
export const at = (p: Comp, i: number): number => (i === 0 ? p.x : i === 1 ? p.y : p.z) as number;
const side = (b: Comp, i: number): number => (i === 0 ? b.w : i === 1 ? b.h : b.d) as number;

/** The least whole number whose square is not under `n`. */
export const rootUp = (n: number): number => { const r = isqrt(n); return r * r < n ? r + 1 : r; };

/**
 * What the last stop that cut a move short met: the way from it to the mover, along the
 * move and across it, and how long that is. `turn` and `slide` read it.
 */
export const N = [0, 0, 1];
/** Whether that stop was against an outline, and the axis that lies across the move in the outline's plane. */
export let bent = false, across = 1;
/** Sets the two (round.ts, which reads them as they are). */
export function met(b: boolean, ac: number): void { bent = b; across = ac; }
/** The same, kept by `turn` for the `slide` that follows it: other sweeps come between the two. */
const KEPT = [0, 0, 1];
let keptAcross = 1, live = false;

// A polygon that bends inwards is met as pieces that do not. `whole`: the pieces of a ring of
// corners. `cuts`: for a piece, which of its sides are cuts across the polygon and not sides of it.
export const whole = new WeakMap<number[], number[][]>(), cuts = new WeakMap<number[], boolean[]>();

/**
 * The convex pieces of the polygon `c` (itself, alone, when it bends nowhere inwards): round.ts cuts one up. A turned
 * box's corners are kept as one piece.
 */
export function pieces(c: number[]): number[][] {
  return whole.get(c) ?? ext.cutUp!(c);
}

// The box of an entity as its `rot` turns it: the two axes it lies in, its corners (doubled, from
// the corner of the box that holds them), and that box.
let pu = 0, pv = 1;
export const TURNED = [0, 0, 0, 0, 0, 0, 0, 0], HOLD = [0, 0, 0, 0];
// The same corners for a mover that stands turned, while TURNED has those of what is in its way.
const MT = [0, 0, 0, 0, 0, 0, 0, 0];
export const SC: [number, number] = [0, 0];
whole.set(TURNED, [TURNED]);

// A box that a `rot` or `quat` turns is met as turned (2026-12-16, as Godot turns a shape with its node): what stands
// still or is carried, solid or not, goes as if it said `poly turned`. One that moves by itself (vel: a mover, a car, a
// walker that faces its way) and a rigid body keep their box unless they say it.
const TURNED_POLY: Comp = { pts: 'turned' };
/** The `poly` of `id`, or `poly turned` for a turned box as above. */
export function polyOf(w: World, id: number): Comp | undefined {
  const p = w.comps.get('poly')?.get(id);
  return p ?? (!w.has(id, 'round') && !w.has(id, 'vel') && !w.has(id, 'rigid') && (w.has(id, 'rot') || w.has(id, 'quat')) ? TURNED_POLY : undefined);
}
whole.set(MT, [MT]);

/**
 * Fills the above for an entity whose `poly` says `turned` (its corners into `c`). False when it stands as its box: no
 * `rot`, or one at 0, or (unless `loose`: for overlap, and for a mover's own outline) not a solid.
 */
export function turnedBox(w: World, id: number, loose?: boolean, c = TURNED): boolean {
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
export function quatBox(w: World, id: number, loose?: boolean, q = w.comps.get('quat')?.get(id), spun = false): boolean {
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
export const AH = new Float64Array(3), AU = new Float64Array(9), AM = [0, 0, 0], BP: number[] = [];
const BC = new Float64Array(3), BH = new Float64Array(3), BU = new Float64Array(9);
let BO = false, bu = 0, bv = 1, bk = 2, bk0 = 0, bk1 = 0, bn = 0;
const E3 = new Float64Array(3);
// The lines to look along, three numbers each, and how far apart the mover and the other are on one.
let LINES = new Float64Array(3 * 64);
let nl = 0, lo0 = 0, hi0 = 0;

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
      const c = ext.corners!(op.pts as string);
      if (!c.length) return NaN;
      ps = pieces(c);
    } else ring = true;
  } else return NaN;
  bk0 = 2 * r[bk] - AM[bk]; bk1 = 2 * (r[bk] + r[bk + 3]) - AM[bk];
  if (ring && a !== 2) {
    // Across z: the shadow of the mover beside the circle, against the circle, exactly as a polygon
    // that moves meets one (in `stop`: the circle the mover, the other way).
    const t = ext.beside!(cur, r, to, way, a);
    if (t !== to) { bent = true; across = 1 - a; }
    return t;
  }
  const lift = a === 1 && way > 0 && lifts(w, id, o);
  let t = to;
  if (ps) for (let m = 0; m < ps.length; m++) { prism(ps[m], 2 * r[0] - AM[0], 2 * r[1] - AM[1]); t = stopped3(t, way, cur, a, lift); }
  else {
    if (ring) bn = ext.ring!(2 * r[0] + r[3] - AM[0], 2 * r[1] + r[4] - AM[1], Math.min(r[3], r[4]));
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
  return (c.get('round')?.has(id) && !c.get('poly')?.has(id) && square(w, id)) || unturned(c, id);
}

/** Whether no `rot` at an angle and no `quat` turns `id`. */
function unturned(c: Map<string, Table>, id: number): boolean {
  const rt = c.get('rot'), rr = rt ? rt.at(id) : -1;
  return (rr < 0 || !rt!.read(R_ANGLE)[rr]) && !c.get('quat')?.has(id);
}

/** Whether the box of `id` is square in x and y (or it has none): round on it is a circle, not a capsule. */
function square(w: World, id: number): boolean {
  const bt = w.comps.get('box'), br = bt ? bt.at(id) : -1;
  return br < 0 || bt!.read(B_W)[br] === bt!.read(B_H)[br];
}

/** Whether `id` is met as its box or the circle in it, as `meets` asks: no `poly`, not a capsule, not turned (a circle turned is itself). */
function plain(w: World, id: number): boolean {
  const c = w.comps;
  return !c.get('poly')?.has(id) && (c.get('round')?.has(id) ? square(w, id) : unturned(c, id));
}

/**
 * In the index a turned solid has the box that holds it turned, so that what comes near it finds
 * it. True when `id` stands turned; `loose` as for `turnedBox`.
 */
function grow(w: World, id: number, r: Block, loose?: boolean): boolean {
  if (asBox(w, id)) return false;
  /*capsule*/if (ext.fresh!(w, id, true)) return ext.grown!(w, id, r, loose);/*/capsule*/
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
  const c = ext.corners!(pl.pts as string);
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

/** The same for an outline that may bend inwards: does one of its pieces? */
export function touches(c: number[], x0: number, y0: number, x1: number, y1: number): boolean {
  const ps = pieces(c);
  for (let i = 0; i < ps.length; i++) if (within(ps[i], x0, y0, x1, y1)) return true;
  return false;
}

// The boxes of the two that `meets` is asked about: their own, or the ones that hold them turned.
export const HA: Block = [0, 0, 0, 0, 0, 0, 0], HB: Block = [0, 0, 0, 0, 0, 0, 0];

/** Fills `r` with the box of `id`: its own, or the one that holds it as it stands turned (true then). */
function hold(w: World, id: number, r: Block): boolean {
  boxIn(w, id, r);
  return grow(w, id, r, true);
}

/**
 * Fills `r` with the box of `id`, its own: from the columns (pos x y z and box w h d are columns 0 to 2), as `boxOf`
 * reads them, not through views, which a world copied for each state of a search makes afresh.
 */
function boxIn(w: World, id: number, r: Block): void {
  const pt = w.comps.get('pos')!, bt = w.comps.get('box')!, pr = pt.at(id), br = bt.at(id);
  for (let i = 0; i < 3; i++) { r[i] = pt.read(i)[pr] as number; r[i + 3] = bt.read(i)[br] as number; }
}

/** Does `id`, which stands turned, overlap the box `r`? (Along the axis `rot` turns it about, `meets` has seen that it does.) */
function turnedMeets(w: World, id: number, r: Block): boolean {
  if (quatBox(w, id, true)) return comes(r, r, 3, -1, 0);
  turnedBox(w, id, true);
  const x0 = 2 * (r[pu] - HOLD[0]), y0 = 2 * (r[pv] - HOLD[1]);
  return within(TURNED, x0, y0, x0 + 2 * r[pu + 3], y0 + 2 * r[pv + 3]);
}

/** Does the polygon whose corners `pts` names, standing at `at`, overlap the box `o`? `poly turned` (where it stands as its box) names none: it is its box. */
const inside = (pts: string, at: Block, o: Block): boolean => pts === 'turned' || ext.inside!(pts, at, o);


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
    if (polyOf(w, a)?.pts !== 'turned' && polyOf(w, b)?.pts !== 'turned'/*capsule*/ && !ext.fresh!(w, a, true) && !ext.fresh!(w, b, true)/*/capsule*/) return false;
  }
  const ta = !simple && hold(w, a, HA), tb = !simple && hold(w, b, HB);
  if (simple) { boxIn(w, a, HA); boxIn(w, b, HB); }
  for (let i = 0; i < 3; i++) if (!(HA[i] < HB[i] + HB[i + 3] && HA[i] + HA[i + 3] > HB[i])) return false;
  /*capsule*/const m = ext.byParts!(w, a, b);
  if (m != null) return m;/*/capsule*/
  if ((ta && !turnedMeets(w, a, HB)) || (tb && !turnedMeets(w, b, HA))) return false;
  const apoly = simple ? undefined : polyOf(w, a), bpoly = simple ? undefined : polyOf(w, b);
  if ((apoly && !ta && !inside(apoly.pts as string, HA, HB)) || (bpoly && !tb && !inside(bpoly.pts as string, HB, HA))) return false;
  const ar = w.has(a, 'round'), br = w.has(b, 'round');
  if (!ar && !br) return true;
  return ext.circles!(ar, br);
}

/**
 * The stop at `stop` if that is before `to`, never behind where the mover is unless what it
 * stands on has come up under it (`lift`); what it met is kept for `turn` and `slide`.
 */
export function cutShort(to: number, way: number, from: number, stop: number, na: number, nb: number, len: number, lift?: boolean): number {
  const res = way > 0 ? Math.min(to, lift ? stop : Math.max(stop, from)) : Math.max(to, Math.min(stop, from));
  if (res !== to) { N[0] = na; N[1] = nb; N[2] = len; }
  return res;
}

/**
 * Where a mover stops against a polygon with corners `c` (a turned box's four, or a piece of a polygon). A box stops at
 * the nearest the polygon comes within the box's own span across the move; a circle (`mr`) as round.ts `roll` says.
 * What cannot be had exactly is rounded towards the mover: a stop is never inside the polygon.
 */
// For the pieces of a polygon that bends inwards: which sides of the piece that stands in the
// way, and of the piece that moves, are cuts. Nothing is met on a cut, so no way out is taken from one.
export let seam: boolean[] | undefined, mseam: boolean[] | undefined;
/** Sets the two (round.ts). */
export function seams(s: boolean[] | undefined, m: boolean[] | undefined): void { seam = s; mseam = m; }

export function stoppedPoly(to: number, way: number, cur: number[], size: number[], a: number, r: Block, mr: boolean, c: number[], lift?: boolean): number {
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
  return ext.roll!(to, way, cur, size, a, r, c, lift);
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
export function stoppedShapes(to: number, way: number, cur: number[], a: number, r: Block, mc: number[], oc: number[], lift?: boolean): number {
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
const C2 = [0, 0], Z2 = [0, 0];
export const CB = [0, 0], CS = [0, 0];
const R2: Block = [0, 0, 0, 0, 0, 0, 0];
export const MB: Block = [0, 0, 0, 0, 0, 0, 0];
export const BOX = [0, 0, 0, 0, 0, 0, 0, 0];
const BOXES = [BOX];

/** Whether `o` turns as the ticks go by. */
function spins(w: World, o: number): boolean {
  const q = w.get(o, 'quat');
  return !!(w.get(o, 'rot')?.spin || (q && (q.sx || q.sy || q.sz)));
}

/** Whether the solid `o`, moving or turning, carries the body `id`: what has come up under it then lifts it. */
export function lifts(w: World, id: number, o: number): boolean {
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
  /*capsule*/if (ext.fresh!(w, id) || (o >= 0 && ext.fresh!(w, o))) {
    const t = ext.partStop!(w, id, o, to, way, cur, size, a, r);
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
  else if (flat && !mr && mp && ext.corners!(mp.pts as string).length) mc = ext.corners!(mp.pts as string);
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
      } else t = ext.rounded!(to, way, c2, s2, ai, r2, mr, rr);
      if (t !== to) { bent = true; across = a === u ? v : u; }
      return t;
    }
  }
  if (t !== to) bent = false;
  return t;
}

/**
 * After a stop along `a`: what it met is kept for `slide`. A round mover with `bounce` (`bn`) that met an outline has
 * its speed turned along it (round.ts `bounce`). True when the speed was dealt with there.
 */
function turn(id: number, v: Comp, a: number, bn: Comp | undefined, rest: number, cur: number[], size: number[], to: number): boolean {
  live = bent;
  if (bent) { KEPT[0] = N[0]; KEPT[1] = N[1]; KEPT[2] = N[2]; keptAcross = across; }
  if (!bn || !bent || !now.w.has(id, 'round')) return false;
  return ext.bounce!(id, v, a, bn, rest, cur, size, to);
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
    if (w.names[s] === ride/*pass*/ || lets(w, id, s)/*/pass*/) continue;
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
  if (!ext.corners && (w.comps.get('round')?.size || w.comps.get('poly')?.size)) throw new Error("'round' or 'poly' is used but its part was not loaded: name it in a scene or a script of the game");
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
round.pushed = pushed;
round.spun = spun;
round.carry = carry;
